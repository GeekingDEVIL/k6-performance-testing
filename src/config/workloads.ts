/**
 * Workload models. Each returns k6 `scenarios`; durations shrink under the `ci` profile so a pull request
 * runs the whole shape in a couple of minutes while `full` is the model you would run before a release.
 *
 * Open models (arrival rate) are used wherever the question is "what happens at N requests per second":
 * they keep applying load when the system slows down, which is how real users behave. Closed models (VUs)
 * are used for smoke and soak where a steady, bounded concurrency is the point.
 */
import type { Scenario } from "k6/options";

import { byProfile } from "./env.ts";

type Scenarios = Record<string, Scenario>;

export const smoke = (): Scenarios => ({
  smoke: { executor: "constant-vus", vus: 1, duration: byProfile("1m", "20s"), exec: "journey" },
});

/** Average expected traffic: ramp to the target arrival rate, hold, ramp down. Mixed traffic by weight. */
export const load = (): Scenarios => {
  const rate = (share: number) => Math.max(1, Math.round(byProfile(40, 12) * share));
  const stages = (target: number) => [
    { duration: byProfile("2m", "20s"), target },
    { duration: byProfile("5m", "40s"), target },
    { duration: byProfile("1m", "10s"), target: 0 },
  ];
  const common = {
    executor: "ramping-arrival-rate",
    startRate: 1,
    timeUnit: "1s",
    preAllocatedVUs: 20,
    maxVUs: 200,
  } as const;
  return {
    browse: { ...common, exec: "browse", stages: stages(rate(0.6)) },
    deposits: { ...common, exec: "deposit", stages: stages(rate(0.2)) },
    payouts: { ...common, exec: "payout", stages: stages(rate(0.2)) },
  };
};

/** Well beyond average traffic, in steps, to see where latency and errors start to climb. */
export const stress = (): Scenarios => ({
  stress: {
    executor: "ramping-arrival-rate",
    startRate: byProfile(20, 5),
    timeUnit: "1s",
    preAllocatedVUs: 50,
    maxVUs: 500,
    exec: "journey",
    stages: [
      { duration: byProfile("2m", "15s"), target: byProfile(50, 6) },
      { duration: byProfile("2m", "15s"), target: byProfile(100, 10) },
      { duration: byProfile("2m", "15s"), target: byProfile(200, 14) },
      { duration: byProfile("2m", "15s"), target: byProfile(300, 18) },
      { duration: byProfile("1m", "10s"), target: 0 },
    ],
  },
});

/** A sudden burst on top of a quiet baseline, then quiet again: does the service recover, and how fast? */
export const spike = (): Scenarios => ({
  spike: {
    executor: "ramping-arrival-rate",
    startRate: byProfile(5, 1),
    timeUnit: "1s",
    preAllocatedVUs: 50,
    maxVUs: 500,
    exec: "journey",
    stages: [
      { duration: byProfile("1m", "10s"), target: byProfile(5, 1) },
      { duration: byProfile("10s", "5s"), target: byProfile(150, 15) },
      { duration: byProfile("1m", "15s"), target: byProfile(150, 15) },
      { duration: byProfile("10s", "5s"), target: byProfile(5, 1) },
      { duration: byProfile("2m", "20s"), target: byProfile(5, 1) },
    ],
  },
});

/** Steady moderate load for a long time: leaks, growing tables, slow drift show up here and nowhere else. */
export const soak = (): Scenarios => ({
  soak: {
    executor: "constant-vus",
    vus: byProfile(10, 3),
    duration: byProfile("30m", "1m"),
    exec: "journey",
  },
});

/** Keep increasing arrival rate until aborting thresholds trip; the last healthy stage is the capacity. */
export const breakpoint = (): Scenarios => ({
  breakpoint: {
    executor: "ramping-arrival-rate",
    startRate: byProfile(10, 2),
    timeUnit: "1s",
    preAllocatedVUs: 100,
    maxVUs: 1000,
    exec: "journey",
    // Roughly one extra iteration per second each second: slow enough that the abort point is a real capacity figure.
    stages: [{ duration: byProfile("10m", "1m"), target: byProfile(600, 60) }],
  },
});

/** Short bursts of concurrent identical requests; the metric of interest is correctness, not latency. */
export const concurrency = (): Scenarios => ({
  idempotency: {
    executor: "constant-arrival-rate",
    rate: byProfile(10, 4),
    timeUnit: "1s",
    duration: byProfile("2m", "30s"),
    preAllocatedVUs: 20,
    maxVUs: 100,
    exec: "idempotentBurst",
  },
});
