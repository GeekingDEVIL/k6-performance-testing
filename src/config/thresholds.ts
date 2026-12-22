/**
 * Service-level objectives expressed as k6 thresholds. Every HTTP request carries a `name` tag of the form
 * "METHOD /templated/path" so per-endpoint thresholds have bounded cardinality (no ids in tags).
 */
import type { Threshold } from "k6/options";

export type Thresholds = Record<string, Threshold[] | string[]>;

/** Latency budgets per endpoint, in milliseconds. p95 is the headline; p99 catches the tail. */
export const latencyBudgetMs: Record<string, { p95: number; p99: number }> = {
  "GET /health": { p95: 50, p99: 100 },
  "GET /v1/me": { p95: 150, p99: 300 },
  "GET /v1/wallets": { p95: 200, p99: 400 },
  "POST /v1/wallets": { p95: 250, p99: 500 },
  "POST /v1/deposits": { p95: 300, p99: 600 },
  "POST /v1/simulate/deposits/{id}/confirm": { p95: 300, p99: 600 },
  "POST /v1/payouts": { p95: 400, p99: 800 },
  "POST /v1/simulate/payouts/{id}/complete": { p95: 300, p99: 600 },
  "GET /v1/transactions": { p95: 300, p99: 600 },
  "GET /v1/payouts/{id}": { p95: 150, p99: 300 },
};

/** The default SLO set: strict enough to catch a regression, loose enough to pass on a laptop. */
export function sloThresholds(multiplier = 1): Thresholds {
  const thresholds: Thresholds = {
    http_req_failed: ["rate<0.01"],
    http_req_duration: [`p(95)<${500 * multiplier}`, `p(99)<${1000 * multiplier}`],
    checks: ["rate>0.99"],
    business_errors: ["count<1"],
  };
  for (const [name, budget] of Object.entries(latencyBudgetMs)) {
    thresholds[`http_req_duration{name:${name}}`] = [
      `p(95)<${Math.round(budget.p95 * multiplier)}`,
      `p(99)<${Math.round(budget.p99 * multiplier)}`,
    ];
  }
  return thresholds;
}

/** Thresholds that stop the test as soon as the system breaks: used by the breakpoint test. */
export function abortingThresholds(): Thresholds {
  return {
    http_req_failed: [{ threshold: "rate<0.05", abortOnFail: true, delayAbortEval: "15s" }],
    http_req_duration: [{ threshold: "p(95)<1500", abortOnFail: true, delayAbortEval: "15s" }],
    checks: ["rate>0.95"],
  };
}
