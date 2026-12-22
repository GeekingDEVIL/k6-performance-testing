/**
 * User journeys: the units of work that scenarios schedule. Each is a plain exported function so the same
 * journey can be driven by a smoke VU, a load arrival rate or a breakpoint ramp.
 */
import { group, sleep } from "k6";

import { byProfile } from "../config/env.ts";
import type { SandboxClient } from "./client.ts";
import { amount, bankDestination, cryptoDestination, pick, uuid } from "./data.ts";
import {
  depositE2E,
  duplicateResources,
  idempotentReplays,
  inProgressConflicts,
  payoutE2E,
} from "./metrics.ts";
import type { Tenant } from "./setup.ts";
import { walletOf } from "./setup.ts";

/** Read-mostly traffic: the dashboard a merchant keeps open. */
export function browseJourney(client: SandboxClient, tenant: Tenant): void {
  group("browse", () => {
    client.me();
    client.listWallets();
    client.listTransactions(walletOf(tenant, "USDT"));
  });
  think();
}

/** Create a deposit and confirm it, the way an on-chain watcher would. */
export function depositJourney(client: SandboxClient, tenant: Tenant): void {
  group("deposit", () => {
    const started = Date.now();
    const walletId = walletOf(tenant, pick(["USDT", "EUR"]));
    const deposit = client.data<{ id: string }>(client.createDeposit(walletId, amount(10, 500)));
    if (!deposit) return;
    client.confirmDeposit(deposit.id);
    depositE2E.add(Date.now() - started);
  });
  think();
}

/** Create a payout with an idempotency key and settle it. */
export function payoutJourney(client: SandboxClient, tenant: Tenant): void {
  group("payout", () => {
    const started = Date.now();
    const currency = pick(["USDT", "EUR"] as const);
    const destination = currency === "EUR" ? bankDestination() : cryptoDestination();
    const res = client.createPayout(walletOf(tenant, currency), amount(1, 20), destination, uuid());
    const payout = res.status === 201 ? client.data<{ id: string }>(res) : null;
    if (payout) {
      client.completePayout(payout.id);
      client.getPayout(payout.id);
      payoutE2E.add(Date.now() - started);
    }
  });
  think();
}

/** The full mix in one iteration: what the smoke, stress, spike, soak and breakpoint tests schedule. */
export function fullJourney(client: SandboxClient, tenant: Tenant): void {
  client.health();
  browseJourney(client, tenant);
  depositJourney(client, tenant);
  payoutJourney(client, tenant);
}

/**
 * Correctness under concurrency: fire `fanOut` identical payout requests at once with one idempotency key.
 * Exactly one may create a resource; the rest must be replays (200 + Idempotent-Replayed) or 409 in-progress.
 */
export function idempotentBurst(client: SandboxClient, tenant: Tenant, fanOut = 5): void {
  const key = uuid();
  const walletId = walletOf(tenant, "USDT");
  const body = { wallet_id: walletId, amount: amount(1, 5), destination: cryptoDestination() };
  const responses = client.batchPost(
    "/v1/payouts",
    "POST /v1/payouts (burst)",
    body,
    { "Idempotency-Key": key },
    fanOut,
  );

  const created = responses.filter((r) => r.status === 201 && r.headers["Idempotent-Replayed"] !== "true");
  const replayed = responses.filter((r) => r.headers["Idempotent-Replayed"] === "true");
  const inProgress = responses.filter((r) => r.status === 409);
  idempotentReplays.add(replayed.length);
  inProgressConflicts.add(inProgress.length);
  if (created.length > 1) duplicateResources.add(created.length - 1);

  const ids = new Set(
    responses
      .filter((r) => r.status === 201 || r.status === 200)
      .map((r) => (r.json("data.id") as string) ?? ""),
  );
  if (ids.size > 1) duplicateResources.add(ids.size - 1);
}

function think(): void {
  sleep(byProfile(Math.random() * 2 + 0.5, Math.random() * 0.5 + 0.1));
}
