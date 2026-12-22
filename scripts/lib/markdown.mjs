/** Render a compact k6 summary as GitHub-flavoured Markdown for the job summary. Pure. */

export function summaryToMarkdown(summary) {
  const m = summary.metrics ?? {};
  const failed = (summary.thresholds ?? []).filter((t) => !t.ok);
  const reqs = m.http_reqs?.values ?? {};
  const dur = m.http_req_duration?.values ?? {};
  const failedRate = m.http_req_failed?.values?.rate ?? 0;
  const checks = m.checks?.values?.rate ?? 0;
  const lines = [];
  lines.push(
    `### k6 \`${summary.test}\` (${summary.profile}) ${failed.length === 0 ? "✅ passed" : `❌ ${failed.length} threshold(s) failed`}`,
  );
  lines.push("");
  lines.push("| requests | req/s | failed | checks | p95 | p99 | duration |");
  lines.push("| ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  lines.push(
    `| ${Math.round(reqs.count ?? 0)} | ${(reqs.rate ?? 0).toFixed(1)} | ${pct(failedRate)} | ${pct(checks)} | ${ms(dur["p(95)"])} | ${ms(dur["p(99)"])} | ${((summary.durationMs ?? 0) / 1000).toFixed(0)}s |`,
  );
  if (failed.length) {
    lines.push("", "**Failed thresholds**", "");
    for (const t of failed)
      lines.push(`- \`${t.metric}\`: \`${t.expression}\` observed ${describe(m[t.metric])}`);
  }
  const endpoints = Object.entries(m)
    .filter(([k, v]) => v.type === "trend" && k.startsWith("http_req_duration{name:"))
    .sort(([a], [b]) => a.localeCompare(b));
  if (endpoints.length) {
    lines.push(
      "",
      "<details><summary>Latency by endpoint (ms)</summary>",
      "",
      "| endpoint | avg | p95 | p99 | max |",
      "| --- | ---: | ---: | ---: | ---: |",
    );
    for (const [k, v] of endpoints) {
      const name = k.replace(/^http_req_duration\{name:(.*)\}$/, "$1");
      lines.push(
        `| ${name} | ${ms(v.values.avg)} | ${ms(v.values["p(95)"])} | ${ms(v.values["p(99)"])} | ${ms(v.values.max)} |`,
      );
    }
    lines.push("", "</details>");
  }
  return lines.join("\n") + "\n";
}

function describe(metric) {
  if (!metric) return "n/a";
  const v = metric.values ?? {};
  if (metric.type === "rate") return pct(v.rate ?? 0);
  if (metric.type === "counter") return `count ${v.count ?? 0}`;
  if (metric.type === "trend") return `p95 ${ms(v["p(95)"])}`;
  return JSON.stringify(v);
}
const pct = (r) => `${(r * 100).toFixed(2)}%`;
const ms = (n) => (typeof n !== "number" ? "-" : n >= 100 ? `${n.toFixed(0)}ms` : `${n.toFixed(1)}ms`);
