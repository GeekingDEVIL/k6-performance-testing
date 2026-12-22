#!/usr/bin/env node
/**
 * Usage: node scripts/compare-baseline.mjs <test> [--baseline <file>] [--tolerance 0.25] [--update]
 * Compares reports/<test>-summary.json with the baseline (default baselines/<test>.json). Exit 1 on regression.
 * --update rewrites the baseline from the current summary (after a human decided the new numbers are right).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { cpus, platform } from "node:os";
import { dirname } from "node:path";

import { compare, informationalReason, renderTable } from "./lib/compare.mjs";

const args = process.argv.slice(2);
const test = args.find((a) => !a.startsWith("--") && !args.includes(`--${a}`) && !isFlagValue(a));
if (!test) {
  console.error("usage: compare-baseline.mjs <test> [--baseline file] [--tolerance 0.25] [--update]");
  process.exit(2);
}
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? fallback : args[i + 1];
};
const reportsDir = process.env.REPORTS_DIR ?? "reports";
const currentPath = `${reportsDir}/${test}-summary.json`;
const baselinePath = flag("baseline", `baselines/${test}.json`);
const tolerance = Number(flag("tolerance", "0.25"));

if (!existsSync(currentPath)) {
  console.error(`No summary at ${currentPath}; run the test first`);
  process.exit(2);
}
const current = JSON.parse(readFileSync(currentPath, "utf8"));
const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : null;

if (args.includes("--update")) {
  mkdirSync(dirname(baselinePath), { recursive: true });
  const recordedOn = {
    ci: Boolean(process.env.GITHUB_ACTIONS),
    platform: platform(),
    cpus: cpus().length,
    node: process.version,
  };
  writeFileSync(baselinePath, JSON.stringify({ ...current, recordedOn }, null, 2));
  console.log(
    `Baseline written to ${baselinePath} (recorded ${recordedOn.ci ? "in CI" : "locally"}, ${recordedOn.cpus} CPUs)`,
  );
  process.exit(0);
}

const result = compare(current, baseline, { tolerance });
const informational = informationalReason(baseline);
console.log(
  `# ${test}: ${result.hasBaseline ? `compared with ${baselinePath}` : "no baseline, recording only"}`,
);
if (informational) console.log(`> Informational only: ${informational}.`);
console.log(renderTable(result));
if (result.problems.length) {
  console.log("\nProblems:");
  for (const p of result.problems) console.log(`- ${p}`);
}
process.exit(result.ok || informational ? 0 : 1);

/** True for the value that follows --baseline or --tolerance, so it is not mistaken for the test name. */
function isFlagValue(value) {
  const i = args.indexOf(value);
  return i > 0 && ["--baseline", "--tolerance"].includes(args[i - 1]);
}
