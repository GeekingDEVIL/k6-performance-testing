/**
 * Correctness under concurrency. Payments APIs promise that one idempotency key creates at most one payout,
 * however many identical requests arrive at once. This test fires bursts of identical requests and fails if
 * a single duplicate resource is ever created. Latency is secondary here; the metric that matters is a count
 * that must stay at zero.
 */
import type { Options } from "k6/options";

import { concurrency } from "../config/workloads.ts";
import { actor, setupTenants, summary } from "../lib/harness.ts";
import { idempotentBurst } from "../lib/journeys.ts";
import type { SetupData } from "../lib/setup.ts";

export const options: Options = {
  scenarios: concurrency(),
  thresholds: {
    idempotency_duplicates_created: ["count==0"],
    // Every burst has fan-out 5, so at least 4 of 5 responses are replays or in-progress conflicts.
    idempotency_replays: ["count>0"],
    http_req_failed: ["rate<0.01"], // 409 is not a failure for k6 (4xx are), but 5xx would be
    checks: ["rate>0.99"],
    "http_req_duration{name:POST /v1/payouts (burst)}": ["p(95)<800"],
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  setupTimeout: "3m",
};

export const setup = setupTenants;

export function idempotentBurstExec(data: SetupData): void {
  const { client, tenant } = actor(data);
  idempotentBurst(client, tenant, 5);
}

export { idempotentBurstExec as idempotentBurst };

export const handleSummary = summary;
