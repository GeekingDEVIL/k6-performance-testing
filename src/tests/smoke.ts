/**
 * Smoke: one user, every journey, strict SLOs. Answers "is the system and the test suite healthy enough to
 * spend real load on?" Runs on every pull request.
 */
import type { Options } from "k6/options";

import { sloThresholds } from "../config/thresholds.ts";
import { smoke } from "../config/workloads.ts";
import { actor, setupTenants, summary } from "../lib/harness.ts";
import type { SetupData } from "../lib/setup.ts";
import { fullJourney } from "../lib/journeys.ts";

export const options: Options = {
  scenarios: smoke(),
  thresholds: sloThresholds(),
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  setupTimeout: "3m",
};

export const setup = setupTenants;

export function journey(data: SetupData): void {
  const { client, tenant } = actor(data);
  fullJourney(client, tenant);
}

export const handleSummary = summary;
