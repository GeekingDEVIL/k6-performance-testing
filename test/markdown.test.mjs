import assert from "node:assert/strict";
import { test } from "node:test";

import { summaryToMarkdown } from "../scripts/lib/markdown.mjs";

const base = {
  test: "smoke",
  profile: "ci",
  durationMs: 20_500,
  thresholds: [
    { metric: "http_req_failed", expression: "rate<0.01", ok: true },
    { metric: "checks", expression: "rate>0.99", ok: true },
  ],
  metrics: {
    http_reqs: { type: "counter", values: { count: 177, rate: 8.5 } },
    http_req_failed: { type: "rate", values: { rate: 0 } },
    checks: { type: "rate", values: { rate: 1 } },
    http_req_duration: { type: "trend", values: { "p(95)": 21.4, "p(99)": 34.9 } },
    "http_req_duration{name:GET /health}": {
      type: "trend",
      values: { avg: 2.3, "p(95)": 2.7, "p(99)": 2.7, max: 2.7 },
    },
    "http_req_duration{name:POST /v1/payouts}": {
      type: "trend",
      values: { avg: 23.7, "p(95)": 34.8, "p(99)": 83.9, max: 196.1 },
    },
  },
};

test("a passing run renders a heading, a KPI row and a per-endpoint table", () => {
  const md = summaryToMarkdown(base);
  assert.match(md, /^### k6 `smoke` \(ci\) ✅ passed/);
  assert.match(md, /\| 177 \| 8.5 \| 0.00% \| 100.00% \| 21.4ms \| 34.9ms \| 21s \|/);
  assert.match(md, /\| GET \/health \| 2.3ms \| 2.7ms \| 2.7ms \| 2.7ms \|/);
  assert.match(md, /\| POST \/v1\/payouts \| 23.7ms \| 34.8ms \| 83.9ms \| 196ms \|/);
  assert.doesNotMatch(md, /Failed thresholds/);
});

test("failed thresholds are listed with the observed value", () => {
  const failing = {
    ...base,
    thresholds: [{ metric: "http_req_failed", expression: "rate<0.01", ok: false }],
    metrics: { ...base.metrics, http_req_failed: { type: "rate", values: { rate: 0.034 } } },
  };
  const md = summaryToMarkdown(failing);
  assert.match(md, /❌ 1 threshold\(s\) failed/);
  assert.match(md, /- `http_req_failed`: `rate<0.01` observed 3.40%/);
});

test("missing metrics do not crash the renderer", () => {
  const md = summaryToMarkdown({ test: "x", profile: "ci", durationMs: 0, thresholds: [], metrics: {} });
  assert.match(md, /### k6 `x` \(ci\) ✅ passed/);
  assert.match(md, /\| 0 \| 0.0 \| 0.00% \| 0.00% \| - \| - \| 0s \|/);
});
