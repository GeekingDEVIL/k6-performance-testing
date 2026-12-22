/**
 * Compare a k6 compact summary against a baseline summary. Pure: no I/O, so it is unit-tested directly.
 * A regression is a p95 that grew by more than `tolerance` (fraction) on any tracked endpoint, a higher
 * error rate than allowed, or any threshold that passed before and fails now.
 */

export const DEFAULTS = { tolerance: 0.25, minAbsoluteMs: 5, maxErrorRate: 0.01 };

/**
 * Latency baselines only mean something on the hardware they were recorded on. A baseline recorded on a laptop
 * must not fail a CI run, and one recorded in CI is the one CI should trust. Returns null when the comparison
 * is binding, or the reason it is informational only.
 */
export function informationalReason(baseline, env = process.env) {
  if (!baseline) return "no baseline yet";
  const inCi = Boolean(env.GITHUB_ACTIONS);
  const recordedInCi = Boolean(baseline.recordedOn?.ci);
  if (inCi && !recordedInCi)
    return "baseline was recorded outside CI; re-record it from a CI artifact to make the gate binding";
  if (!inCi && recordedInCi) return "baseline was recorded in CI; numbers on this machine are not comparable";
  return null;
}

/** Endpoint name from a tagged metric key like `http_req_duration{name:GET /v1/wallets}`. */
export function endpointOf(metricKey) {
  const match = /^http_req_duration\{name:(.+)\}$/.exec(metricKey);
  return match ? match[1] : null;
}

export function latencyTable(summary, stat = "p(95)") {
  const table = {};
  for (const [key, metric] of Object.entries(summary.metrics ?? {})) {
    const endpoint = endpointOf(key);
    if (endpoint && metric.values && typeof metric.values[stat] === "number")
      table[endpoint] = metric.values[stat];
  }
  return table;
}

export function compare(current, baseline, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const rows = [];
  const problems = [];

  const now = latencyTable(current);
  const before = baseline ? latencyTable(baseline) : {};
  for (const endpoint of Object.keys(now).sort()) {
    const cur = now[endpoint];
    const base = before[endpoint];
    let verdict = "new";
    let deltaPct = null;
    if (typeof base === "number") {
      deltaPct = base === 0 ? (cur === 0 ? 0 : Infinity) : (cur - base) / base;
      const grewEnough = cur - base > opts.minAbsoluteMs;
      verdict =
        deltaPct > opts.tolerance && grewEnough
          ? "regressed"
          : deltaPct < -opts.tolerance
            ? "improved"
            : "same";
      if (verdict === "regressed") {
        problems.push(`${endpoint}: p95 ${fmt(base)}ms -> ${fmt(cur)}ms (+${(deltaPct * 100).toFixed(0)}%)`);
      }
    }
    rows.push({ endpoint, baselineP95: base ?? null, currentP95: cur, deltaPct, verdict });
  }

  const errorRate = current.metrics?.http_req_failed?.values?.rate ?? 0;
  if (errorRate > opts.maxErrorRate) {
    problems.push(
      `error rate ${(errorRate * 100).toFixed(2)}% exceeds ${(opts.maxErrorRate * 100).toFixed(2)}%`,
    );
  }

  const failedThresholds = (current.thresholds ?? []).filter((t) => !t.ok);
  for (const t of failedThresholds) problems.push(`threshold failed: ${t.metric} ${t.expression}`);

  return { ok: problems.length === 0, problems, rows, errorRate, hasBaseline: Boolean(baseline) };
}

export function renderTable(result) {
  const lines = [
    "| endpoint | baseline p95 | current p95 | delta | verdict |",
    "| --- | ---: | ---: | ---: | --- |",
  ];
  for (const r of result.rows) {
    const delta = r.deltaPct === null ? "" : `${r.deltaPct >= 0 ? "+" : ""}${(r.deltaPct * 100).toFixed(0)}%`;
    lines.push(
      `| ${r.endpoint} | ${r.baselineP95 === null ? "-" : fmt(r.baselineP95)} | ${fmt(r.currentP95)} | ${delta} | ${icon(r.verdict)} ${r.verdict} |`,
    );
  }
  return lines.join("\n");
}

const icon = (v) => ({ regressed: "🔴", improved: "🟢", same: "⚪", new: "🆕" })[v] ?? "";
const fmt = (n) => (n >= 100 ? n.toFixed(0) : n.toFixed(1));
