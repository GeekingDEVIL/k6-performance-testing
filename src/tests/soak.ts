/**
 * Soak: moderate constant concurrency for a long time. The failure modes it finds (memory growth, slow
 * queries as tables grow, connection leaks) show up as p95 drifting upward, so the threshold is on p95 and
 * on the ratio between the first and last part of the run (computed in handleSummary via tags).
 */
import type { Options } from "k6/options";

import { sloThresholds } from "../config/thresholds.ts";
import { soak } from "../config/workloads.ts";
import { actor, setupTenants, summary } from "../lib/harness.ts";
import { fullJourney } from "../lib/journeys.ts";
import type { SetupData } from "../lib/setup.ts";

export const options: Options = {
  scenarios: soak(),
  thresholds: { ...sloThresholds(1.5) },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  setupTimeout: "3m",
};

export const setup = setupTenants;

export function journey(data: SetupData): void {
  const { client, tenant } = actor(data);
  fullJourney(client, tenant);
}

export const handleSummary = summary;
