/**
 * Breakpoint: ramp the arrival rate until the aborting thresholds trip. k6 stops the test at that point, and the
 * achieved request rate in the summary is the capacity figure. Exit code 99 (threshold abort) is expected and
 * is turned into a pass by scripts/run.sh when BREAKPOINT_EXPECT_ABORT=1.
 */
import type { Options } from "k6/options";

import { abortingThresholds } from "../config/thresholds.ts";
import { breakpoint } from "../config/workloads.ts";
import { actor, setupTenants, summary } from "../lib/harness.ts";
import { fullJourney } from "../lib/journeys.ts";
import type { SetupData } from "../lib/setup.ts";

export const options: Options = {
  scenarios: breakpoint(),
  thresholds: abortingThresholds(),
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  setupTimeout: "3m",
};

export const setup = setupTenants;

export function journey(data: SetupData): void {
  const { client, tenant } = actor(data);
  fullJourney(client, tenant);
}

export const handleSummary = summary;
