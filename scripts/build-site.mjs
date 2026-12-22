#!/usr/bin/env node
/**
 * Usage: node scripts/build-site.mjs <artifacts-dir> <site-dir>
 * Copies this run's reports into site/runs/<timestamp>/, keeps the previous runs already in site/, and writes an
 * index.html listing every run with its headline numbers, newest first (bounded to the last 50 runs).
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [artifacts = "artifacts", site = "site"] = process.argv.slice(2);
const runsDir = join(site, "runs");
mkdirSync(runsDir, { recursive: true });
rmSync(join(site, ".git"), { recursive: true, force: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const sha = (process.env.GITHUB_SHA ?? "local").slice(0, 7);
const runId = `${stamp}-${sha}`;
if (existsSync(artifacts) && readdirSync(artifacts).length) {
  cpSync(artifacts, join(runsDir, runId), { recursive: true });
}

const runs = readdirSync(runsDir).sort().reverse();
for (const stale of runs.slice(50)) rmSync(join(runsDir, stale), { recursive: true, force: true });

const rows = runs.slice(0, 50).map((run) => {
  const dir = join(runsDir, run);
  const tests = readdirSync(dir)
    .filter((f) => f.endsWith("-summary.json"))
    .map((f) => {
      const s = JSON.parse(readFileSync(join(dir, f), "utf8"));
      const failed = (s.thresholds ?? []).filter((t) => !t.ok).length;
      const p95 = s.metrics?.http_req_duration?.values?.["p(95)"];
      const reqs = s.metrics?.http_reqs?.values?.count ?? 0;
      const err = s.metrics?.http_req_failed?.values?.rate ?? 0;
      return `<a class="t ${failed ? "bad" : "ok"}" href="runs/${run}/${s.test}.html"><b>${esc(s.test)}</b> <span>${esc(s.profile)}</span> · ${Math.round(reqs)} req · p95 ${p95 === undefined ? "-" : p95.toFixed(0)}ms · ${(err * 100).toFixed(2)}% err · ${failed ? `${failed} failed` : "all thresholds pass"}</a>`;
    });
  return `<tr><td><code>${esc(run)}</code></td><td>${tests.join("") || "<i>no summaries</i>"}</td></tr>`;
});

writeFileSync(
  join(site, "index.html"),
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>k6 performance reports</title>
<style>body{font:15px/1.5 system-ui,sans-serif;margin:0;background:#0f172a;color:#e2e8f0}header{padding:20px 28px;background:#1e293b}h1{margin:0;font-size:22px}
main{padding:20px 28px}table{border-collapse:collapse;width:100%}td{padding:10px 8px;border-bottom:1px solid #334155;vertical-align:top}
code{color:#94a3b8}.t{display:block;padding:6px 10px;margin:3px 0;border-radius:8px;background:#1e293b;color:#e2e8f0;text-decoration:none;border-left:4px solid #22c55e}.t.bad{border-left-color:#ef4444}
.t span{color:#94a3b8;font-size:12px}.t:hover{background:#263249}p{color:#94a3b8}</style></head><body>
<header><h1>k6 performance reports</h1><p>Newest first. Each entry opens the HTML report k6 wrote for that run; summaries and JUnit files sit next to it.</p></header>
<main><table>${rows.join("")}</table></main></body></html>\n`,
);
writeFileSync(join(site, ".nojekyll"), "");
console.log(`site built with ${runs.length} run(s) at ${site}/index.html`);

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}
