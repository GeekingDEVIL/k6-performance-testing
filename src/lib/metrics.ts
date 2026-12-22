/** Custom metrics shared by every test. Declared once so names and thresholds line up. */
import { Counter, Rate, Trend } from "k6/metrics";

/** Responses that are neither the expected success nor an expected, asserted client error. */
export const businessErrors = new Counter("business_errors");
/** Payout flow end to end: create, settle, read back. */
export const payoutE2E = new Trend("payout_e2e_duration", true);
/** Deposit flow end to end: create, confirm, balance visible. */
export const depositE2E = new Trend("deposit_e2e_duration", true);
/** Idempotency: identical concurrent requests that produced more than one resource. Must stay at 0. */
export const duplicateResources = new Counter("idempotency_duplicates_created");
/** Idempotency: replays recognised by the server (header Idempotent-Replayed). */
export const idempotentReplays = new Counter("idempotency_replays");
/** Idempotency: in-flight conflicts (409) answered while the first request was still running. */
export const inProgressConflicts = new Counter("idempotency_in_progress_conflicts");
/** Share of responses that were rate limited; rate limiting is a feature, but perf runs raise the limit. */
export const rateLimited = new Rate("rate_limited");
