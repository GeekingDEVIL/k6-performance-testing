/**
 * A thin client over k6/http for the payments sandbox. It owns the three things that make or break a
 * load test's data quality: a bounded `name` tag per endpoint, consistent checks, and classification of
 * unexpected responses into the `business_errors` metric.
 */
import http from "k6/http";
import type { RefinedResponse, RequestBody, ResponseType } from "k6/http";
import { check } from "k6";

import { env } from "../config/env.ts";
import { businessErrors, rateLimited } from "./metrics.ts";

export interface Envelope<T> {
  data: T;
  meta?: { limit: number; offset: number; total: number; has_more: boolean };
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown; request_id?: string };
}

export interface Wallet {
  id: string;
  currency: string;
  balance: string;
  available_balance: string;
}
export interface Deposit {
  id: string;
  wallet_id: string;
  amount: string;
  status: string;
}
export interface Payout {
  id: string;
  wallet_id: string;
  amount: string;
  fee: string;
  status: string;
}

type Res = RefinedResponse<ResponseType | undefined>;

export class SandboxClient {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string = env.baseUrl,
  ) {}

  /** Fail fast: a service that takes longer than this is already failing the SLO by a wide margin. */
  private static readonly TIMEOUT = "10s";

  private headers(extra: Record<string, string> = {}) {
    return {
      "Content-Type": "application/json",
      Accept: "application/json",
      "X-API-Key": this.apiKey,
      ...extra,
    };
  }

  /** GET with a templated `name` tag; `expect` lists the statuses that are correct for this call. */
  get(path: string, name: string, expect: number[] = [200]): Res {
    const res = http.get(`${this.baseUrl}${path}`, {
      headers: this.headers(),
      tags: { name },
      timeout: SandboxClient.TIMEOUT,
    });
    return this.classify(res, name, expect);
  }

  post(
    path: string,
    name: string,
    body: unknown,
    extra: Record<string, string> = {},
    expect: number[] = [201],
  ): Res {
    const payload: RequestBody = body === undefined ? "" : JSON.stringify(body);
    const res = http.post(`${this.baseUrl}${path}`, payload, {
      headers: this.headers(extra),
      tags: { name },
    });
    return this.classify(res, name, expect);
  }

  /** The same POST `fanOut` times in parallel (one k6 batch) for concurrency tests; statuses are asserted by the caller. */
  batchPost(path: string, name: string, body: unknown, extra: Record<string, string>, fanOut: number): Res[] {
    const payload = JSON.stringify(body);
    const requests = Array.from({ length: fanOut }, () => ({
      method: "POST" as const,
      url: `${this.baseUrl}${path}`,
      body: payload,
      // 409 (in progress) and 200 (replay) are correct answers here, so they must not count as http_req_failed.
      params: {
        headers: this.headers(extra),
        tags: { name },
        responseCallback: http.expectedStatuses(200, 201, 409),
      },
    }));
    const responses = http.batch(requests) as unknown as Res[];
    for (const res of responses) {
      rateLimited.add(res.status === 429);
      const ok = check(
        res,
        { [`${name} -> 201|200|409`]: (r) => [200, 201, 409].includes(r.status) },
        { name },
      );
      if (!ok) businessErrors.add(1, { name, status: String(res.status) });
    }
    return responses;
  }

  /**
   * The `data` member of a JSON envelope, or null when the response is not a usable envelope (timeout, 5xx, HTML
   * error page). Callers stop their flow on null; the failure itself was already recorded by classify(), so a
   * degraded service produces failed checks and business_errors, not a storm of script exceptions.
   */
  data<T>(res: Res): T | null {
    if (res.status === 0 || !res.body) return null;
    try {
      const body = res.json() as unknown as Envelope<T> | ApiError | null;
      return body && typeof body === "object" && "data" in body ? body.data : null;
    } catch {
      return null;
    }
  }

  private classify(res: Res, name: string, expect: number[]): Res {
    rateLimited.add(res.status === 429);
    const ok = check(res, { [`${name} -> ${expect.join("|")}`]: (r) => expect.includes(r.status) }, { name });
    if (!ok) {
      businessErrors.add(1, { name, status: String(res.status) });
      if (__ENV.K6_DEBUG_ERRORS)
        console.error(`${name} unexpected ${res.status}: ${String(res.body).slice(0, 300)}`);
    }
    return res;
  }

  // --- Convenience flows ------------------------------------------------------------------------------------

  health(): Res {
    return this.get("/health", "GET /health");
  }

  me(): Res {
    return this.get("/v1/me", "GET /v1/me");
  }

  listWallets(): Wallet[] {
    return this.data<Wallet[]>(this.get("/v1/wallets?limit=20", "GET /v1/wallets")) ?? [];
  }

  createWallet(currency: string): Wallet | null {
    return this.data<Wallet>(this.post("/v1/wallets", "POST /v1/wallets", { currency }));
  }

  createDeposit(walletId: string, amount: string, idempotencyKey?: string): Res {
    const headers: Record<string, string> = idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {};
    return this.post("/v1/deposits", "POST /v1/deposits", { wallet_id: walletId, amount }, headers);
  }

  confirmDeposit(depositId: string): Res {
    return this.post(
      `/v1/simulate/deposits/${depositId}/confirm`,
      "POST /v1/simulate/deposits/{id}/confirm",
      { tx_hash: `0x${"ab".repeat(32)}`, confirmations: 12 },
      {},
      [200],
    );
  }

  createPayout(
    walletId: string,
    amount: string,
    destination: unknown,
    idempotencyKey: string,
    expect = [201],
  ): Res {
    return this.post(
      "/v1/payouts",
      "POST /v1/payouts",
      { wallet_id: walletId, amount, destination },
      { "Idempotency-Key": idempotencyKey },
      expect,
    );
  }

  completePayout(payoutId: string): Res {
    return this.post(
      `/v1/simulate/payouts/${payoutId}/complete`,
      "POST /v1/simulate/payouts/{id}/complete",
      {},
      {},
      [200],
    );
  }

  getPayout(payoutId: string): Payout | null {
    return this.data<Payout>(this.get(`/v1/payouts/${payoutId}`, "GET /v1/payouts/{id}"));
  }

  listTransactions(walletId?: string): Res {
    const query = walletId ? `?wallet_id=${walletId}&limit=20` : "?limit=20";
    return this.get(`/v1/transactions${query}`, "GET /v1/transactions");
  }
}
