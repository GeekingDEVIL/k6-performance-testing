/**
 * Spike: quiet, a sudden burst, quiet again. The interesting numbers are errors during the burst and whether
 * latency returns to baseline afterwards, so the recovery stage carries its own threshold via the stage tag.
 */
import exec from "k6/execution";
import type { Options } from "k6/options";

import { sloThresholds } from "../config/thresholds.ts";
import { spike } from "../config/workloads.ts";
import { actor, setupTenants, summary } from "../lib/harness.ts";
import { fullJourney } from "../lib/journeys.ts";
import type { SetupData } from "../lib/setup.ts";
import { stagesMs } from "../lib/time.ts";

const scenarios = spike();
const spikeScenario = scenarios["spike"];
const stages = spikeScenario && "stages" in spikeScenario ? spikeScenario.stages : [];
// Phases by elapsed time: baseline (stage 1), burst (ramp up, hold, ramp down), recovery (the last stage).
const burstStartsAt = stagesMs(stages, 1);
const recoveryStartsAt = stagesMs(stages, stages.length - 1);

export const options: Options = {
  scenarios,
  thresholds: {
    ...sloThresholds(4),
    http_req_failed: ["rate<0.10"],
    // Recovery: the last stage is quiet again, so requests tagged with it must meet the normal budget.
    "http_req_duration{phase:recovery}": ["p(95)<500"],
    "http_req_failed{phase:recovery}": ["rate<0.01"],
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  setupTimeout: "3m",
};

export const setup = setupTenants;

export function journey(data: SetupData): void {
  const elapsed = Date.now() - exec.scenario.startTime;
  exec.vu.metrics.tags["phase"] =
    elapsed < burstStartsAt ? "baseline" : elapsed < recoveryStartsAt ? "burst" : "recovery";
  const { client, tenant } = actor(data);
  fullJourney(client, tenant);
}

export const handleSummary = summary;
