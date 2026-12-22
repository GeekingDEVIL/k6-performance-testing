/**
 * End-of-test reporting without remote imports: JSON for machines (baseline comparison, history), a
 * self-contained HTML page for people, JUnit XML for CI test tabs. The console summary stays k6's own.
 */
import { env } from "../config/env.ts";

export interface MetricValues {
  [stat: string]: number;
}
export interface Metric {
  type: "counter" | "gauge" | "rate" | "trend";
  contains: string;
  values: MetricValues;
  thresholds?: Record<string, { ok: boolean }>;
}
export interface SummaryData {
  root_group: unknown;
  metrics: Record<string, Metric>;
  state: { testRunDurationMs: number };
}

/** The compact shape we persist for history and baselines: a few numbers per metric, not the whole tree. */
export interface CompactSummary {
  test: string;
  profile: string;
  finishedAt: string;
  durationMs: number;
  thresholds: { metric: string; expression: string; ok: boolean }[];
  metrics: Record<string, { type: string; values: MetricValues }>;
}

export function compact(data: SummaryData): CompactSummary {
  const thresholds: CompactSummary["thresholds"] = [];
  const metrics: CompactSummary["metrics"] = {};
  for (const [name, metric] of Object.entries(data.metrics)) {
    metrics[name] = { type: metric.type, values: metric.values };
    for (const [expression, result] of Object.entries(metric.thresholds ?? {})) {
      thresholds.push({ metric: name, expression, ok: result.ok });
    }
  }
  thresholds.sort((a, b) => a.metric.localeCompare(b.metric) || a.expression.localeCompare(b.expression));
  return {
    test: env.testName,
    profile: env.profile,
    finishedAt: new Date().toISOString(),
    durationMs: Math.round(data.state.testRunDurationMs),
    thresholds,
    metrics,
  };
}

export function toJUnit(summary: CompactSummary): string {
  const failures = summary.thresholds.filter((t) => !t.ok).length;
  const cases = summary.thresholds
    .map((t) => {
      const name = escapeXml(`${t.metric} ${t.expression}`);
      const value = summary.metrics[t.metric]?.values ?? {};
      const observed = escapeXml(JSON.stringify(value));
      return t.ok
        ? `    <testcase classname="${escapeXml(summary.test)}" name="${name}"/>`
        : `    <testcase classname="${escapeXml(summary.test)}" name="${name}">\n      <failure message="threshold breached">${observed}</failure>\n    </testcase>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites>\n  <testsuite name="k6 ${escapeXml(summary.test)}" tests="${summary.thresholds.length}" failures="${failures}" time="${(summary.durationMs / 1000).toFixed(1)}">\n${cases}\n  </testsuite>\n</testsuites>\n`;
}

export function toHtml(summary: CompactSummary): string {
  const failed = summary.thresholds.filter((t) => !t.ok).length;
  const status = failed === 0 ? "PASSED" : `FAILED (${failed} threshold${failed === 1 ? "" : "s"})`;
  const thresholdRows = summary.thresholds
    .map(
      (t) =>
        `<tr class="${t.ok ? "ok" : "bad"}"><td>${escapeHtml(t.metric)}</td><td><code>${escapeHtml(t.expression)}</code></td><td>${t.ok ? "pass" : "FAIL"}</td><td>${escapeHtml(describe(summary.metrics[t.metric]))}</td></tr>`,
    )
    .join("");
  const latencyRows = Object.entries(summary.metrics)
    .filter(([name, m]) => m.type === "trend" && name.startsWith("http_req_duration{"))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, m]) => {
      const v = m.values;
      return `<tr><td>${escapeHtml(name.replace(/^http_req_duration\{name:(.*)\}$/, "$1"))}</td><td>${fmt(v["avg"])}</td><td>${fmt(v["p(90)"])}</td><td>${fmt(v["p(95)"])}</td><td>${fmt(v["p(99)"])}</td><td>${fmt(v["max"])}</td></tr>`;
    })
    .join("");
  const reqs = summary.metrics["http_reqs"]?.values ?? {};
  const failedRate = summary.metrics["http_req_failed"]?.values["rate"] ?? 0;
  const checks = summary.metrics["checks"]?.values["rate"] ?? 0;
  const dur = summary.metrics["http_req_duration"]?.values ?? {};
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>k6 ${escapeHtml(summary.test)} (${escapeHtml(summary.profile)})</title>
<style>body{font:14px/1.45 system-ui,sans-serif;margin:0;background:#0f172a;color:#e2e8f0}header{padding:18px 28px;background:#1e293b;display:flex;gap:18px;align-items:baseline;flex-wrap:wrap}
h1{margin:0;font-size:20px}.badge{padding:3px 10px;border-radius:999px;font-weight:600}.pass{background:#14532d}.fail{background:#7f1d1d}
main{padding:20px 28px;display:grid;gap:22px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
.card{background:#1e293b;border-radius:10px;padding:12px 14px}.card b{display:block;font-size:22px}.card span{color:#94a3b8;font-size:12px}
table{border-collapse:collapse;width:100%;background:#1e293b;border-radius:10px;overflow:hidden}th,td{padding:8px 10px;text-align:left;border-bottom:1px solid #334155;font-variant-numeric:tabular-nums}
th{background:#263249;color:#cbd5e1;font-weight:600}tr.bad td{background:#3f1d1d}code{color:#fbbf24}h2{font-size:15px;margin:0 0 8px;color:#cbd5e1}small{color:#94a3b8}</style></head><body>
<header><h1>k6 &middot; ${escapeHtml(summary.test)}</h1><span class="badge ${failed === 0 ? "pass" : "fail"}">${status}</span><small>profile ${escapeHtml(summary.profile)} &middot; ${(summary.durationMs / 1000).toFixed(0)}s &middot; ${escapeHtml(summary.finishedAt)}</small></header>
<main>
<section class="cards">
<div class="card"><span>requests</span><b>${fmtInt(reqs["count"])}</b><span>${fmt(reqs["rate"])} /s</span></div>
<div class="card"><span>failed requests</span><b>${pct(failedRate)}</b></div>
<div class="card"><span>checks passed</span><b>${pct(checks)}</b></div>
<div class="card"><span>p95 latency</span><b>${fmt(dur["p(95)"])} ms</b><span>p99 ${fmt(dur["p(99)"])} ms &middot; avg ${fmt(dur["avg"])} ms</span></div>
<div class="card"><span>thresholds</span><b>${summary.thresholds.length - failed}/${summary.thresholds.length}</b><span>passed</span></div>
</section>
<section><h2>Thresholds</h2><table><tr><th>metric</th><th>expression</th><th>result</th><th>observed</th></tr>${thresholdRows}</table></section>
<section><h2>Latency by endpoint (ms)</h2><table><tr><th>endpoint</th><th>avg</th><th>p90</th><th>p95</th><th>p99</th><th>max</th></tr>${latencyRows}</table></section>
</main></body></html>`;
}

/** Build the object k6 expects from handleSummary: file path -> content. */
export function reportFiles(data: SummaryData): Record<string, string> {
  const summary = compact(data);
  const base = `${env.reportsDir}/${env.testName}`;
  return {
    [`${base}-summary.json`]: JSON.stringify(summary, null, 2),
    [`${base}.html`]: toHtml(summary),
    [`${base}-junit.xml`]: toJUnit(summary),
  };
}

function describe(metric: { type: string; values: MetricValues } | undefined): string {
  if (!metric) return "";
  const v = metric.values;
  switch (metric.type) {
    case "rate":
      return `rate ${pct(v["rate"] ?? 0)} (${v["passes"] ?? 0} / ${(v["passes"] ?? 0) + (v["fails"] ?? 0)})`;
    case "counter":
      return `count ${fmtInt(v["count"])}`;
    case "trend":
      return `p95 ${fmt(v["p(95)"])} ms, p99 ${fmt(v["p(99)"])} ms, max ${fmt(v["max"])} ms`;
    default:
      return JSON.stringify(v);
  }
}

const fmt = (n: number | undefined) => (n === undefined ? "-" : n >= 100 ? n.toFixed(0) : n.toFixed(1));
// k6's JS runtime has no Intl, so thousands separators are done by hand.
const fmtInt = (n: number | undefined) =>
  n === undefined ? "-" : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const pct = (r: number) => `${(r * 100).toFixed(2)}%`;
const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] ?? c);
const escapeXml = escapeHtml;
