#!/usr/bin/env node
/** Usage: node scripts/summary-to-markdown.mjs <test>... ; appends to $GITHUB_STEP_SUMMARY when set, else prints. */
import { appendFileSync, existsSync, readFileSync } from "node:fs";

import { summaryToMarkdown } from "./lib/markdown.mjs";

const reportsDir = process.env.REPORTS_DIR ?? "reports";
const tests = process.argv.slice(2);
if (tests.length === 0) {
  console.error("usage: summary-to-markdown.mjs <test>...");
  process.exit(2);
}
let out = "";
for (const test of tests) {
  const path = `${reportsDir}/${test}-summary.json`;
  if (!existsSync(path)) {
    out += `### k6 \`${test}\`: no summary found at ${path}\n\n`;
    continue;
  }
  out += summaryToMarkdown(JSON.parse(readFileSync(path, "utf8"))) + "\n";
}
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, out);
else process.stdout.write(out);
