/**
 * Runtime environment for every test, from k6's `__ENV` (set with `-e KEY=value` or exported variables).
 * Nothing else in the suite reads `__ENV` directly, so a new knob has exactly one place to be added.
 */
export type Profile = "ci" | "full";

export const env = {
  /** Base URL of the payments sandbox under test. */
  baseUrl: (__ENV.BASE_URL ?? "http://127.0.0.1:8000").replace(/\/$/, ""),
  /** Admin key used once, in setup(), to provision merchants. Never used by VUs. */
  adminKey: __ENV.ADMIN_KEY ?? "admin-dev-key-change-me",
  /** `ci` shortens every stage so the whole suite fits a pull-request build; `full` is the real model. */
  profile: ((__ENV.PROFILE ?? "ci") as Profile) === "full" ? ("full" as Profile) : ("ci" as Profile),
  /** How many merchants (tenants) to provision; VUs are spread across them like real traffic. */
  merchants: Number(__ENV.MERCHANTS ?? 5),
  /** Where handleSummary writes. */
  reportsDir: __ENV.REPORTS_DIR ?? "reports",
  /** Test name used for report file names; defaults to the script name. */
  testName: __ENV.TEST_NAME ?? "k6",
};

/** Pick a duration or number per profile: `scale("5m", "40s")`. */
export function byProfile<T>(full: T, ci: T): T {
  return env.profile === "full" ? full : ci;
}
