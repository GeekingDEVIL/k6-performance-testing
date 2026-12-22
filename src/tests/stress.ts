/**
 * Stress: step the arrival rate well past the expected peak. Thresholds are relaxed (x3) on purpose: the
 * test documents how the system degrades, it does not pretend the SLO holds at 5x traffic.
 */
import type { Options } from "k6/options";

import { sloThresholds } from "../config/thresholds.ts";
import { stress } from "../config/workloads.ts";
import { actor, setupTenants, summary } from "../lib/harness.ts";
import { fullJourney } from "../lib/journeys.ts";
import type { SetupData } from "../lib/setup.ts";

export const options: Options = {
  scenarios: stress(),
  thresholds: { ...sloThresholds(3), http_req_failed: ["rate<0.05"] },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  setupTimeout: "3m",
};

export const setup = setupTenants;

export function journey(data: SetupData): void {
  const { client, tenant } = actor(data);
  fullJourney(client, tenant);
}

export const handleSummary = summary;
