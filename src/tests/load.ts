/**
 * Load: the expected production mix at the expected arrival rate (60% browse, 20% deposits, 20% payouts),
 * open model, SLO thresholds per endpoint. This is the test whose numbers become the regression baseline.
 */
import type { Options } from "k6/options";

import { sloThresholds } from "../config/thresholds.ts";
import { load } from "../config/workloads.ts";
import { actor, setupTenants, summary } from "../lib/harness.ts";
import { browseJourney, depositJourney, payoutJourney } from "../lib/journeys.ts";
import type { SetupData } from "../lib/setup.ts";

export const options: Options = {
  scenarios: load(),
  thresholds: {
    ...sloThresholds(),
    payout_e2e_duration: ["p(95)<1500"],
    deposit_e2e_duration: ["p(95)<1000"],
    dropped_iterations: ["count<10"], // the arrival rate must be sustainable with the allocated VUs
  },
  summaryTrendStats: ["avg", "min", "med", "p(90)", "p(95)", "p(99)", "max"],
  setupTimeout: "3m",
};

export const setup = setupTenants;

export function browse(data: SetupData): void {
  const { client, tenant } = actor(data);
  browseJourney(client, tenant);
}

export function deposit(data: SetupData): void {
  const { client, tenant } = actor(data);
  depositJourney(client, tenant);
}

export function payout(data: SetupData): void {
  const { client, tenant } = actor(data);
  payoutJourney(client, tenant);
}

export const handleSummary = summary;
