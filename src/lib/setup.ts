/**
 * Provisioning done once in `setup()`: merchants (tenants) with funded wallets. VUs never call the admin API,
 * so the admin key never travels with load traffic and the measured endpoints are the ones real clients use.
 */
import http from "k6/http";
import { fail } from "k6";

import { env } from "../config/env.ts";
import { SandboxClient } from "./client.ts";
import type { Envelope, Wallet } from "./client.ts";
import { uuid } from "./data.ts";

export interface Tenant {
  merchantId: string;
  apiKey: string;
  /** A wallet with a large balance in each currency, so payouts never fail for funds during a run. */
  wallets: Record<string, string>;
}

export interface SetupData {
  tenants: Tenant[];
  startedAt: string;
}

const FUNDING_CURRENCIES = ["USDT", "EUR"] as const;
const FUNDING_AMOUNT = "1000000.00";

export function provisionTenants(count = env.merchants): SetupData {
  const health = http.get(`${env.baseUrl}/health`, { tags: { name: "GET /health" } });
  if (health.status !== 200) fail(`Sandbox not reachable at ${env.baseUrl}: ${health.status} ${health.body}`);

  const tenants: Tenant[] = [];
  for (let i = 0; i < count; i++) {
    const res = http.post(
      `${env.baseUrl}/v1/admin/merchants`,
      JSON.stringify({
        name: `k6 tenant ${i + 1} ${uuid().slice(0, 8)}`,
        email: `k6-${uuid().slice(0, 8)}@example.com`,
      }),
      {
        headers: { "Content-Type": "application/json", "X-Admin-Key": env.adminKey },
        tags: { name: "POST /v1/admin/merchants" },
      },
    );
    if (res.status !== 201) fail(`Could not create merchant: ${res.status} ${res.body}`);
    const merchant = (res.json() as unknown as Envelope<{ id: string; api_key: string }>).data;
    const client = new SandboxClient(merchant.api_key);
    const wallets: Record<string, string> = {};
    for (const currency of FUNDING_CURRENCIES) {
      const wallet = client.createWallet(currency);
      if (!wallet) fail(`Could not create a ${currency} wallet for merchant ${merchant.id}`);
      const deposit = client.data<{ id: string }>(client.createDeposit(wallet.id, FUNDING_AMOUNT));
      if (!deposit) fail(`Could not fund the ${currency} wallet of merchant ${merchant.id}`);
      client.confirmDeposit(deposit.id);
      wallets[currency] = wallet.id;
    }
    tenants.push({ merchantId: merchant.id, apiKey: merchant.api_key, wallets });
  }
  return { tenants, startedAt: new Date().toISOString() };
}

/** The tenant for this VU: round-robin so load is spread like a multi-tenant production system. */
export function tenantFor(data: SetupData, vu: number): Tenant {
  const tenant = data.tenants[(vu - 1) % data.tenants.length];
  if (!tenant) throw new Error("setup() produced no tenants");
  return tenant;
}

export function walletOf(tenant: Tenant, currency: string): string {
  const id = tenant.wallets[currency];
  if (!id) throw new Error(`Tenant ${tenant.merchantId} has no ${currency} wallet`);
  return id;
}

export type { Wallet };
