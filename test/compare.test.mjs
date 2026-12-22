import assert from "node:assert/strict";
import { test } from "node:test";

import {
  compare,
  endpointOf,
  informationalReason,
  latencyTable,
  renderTable,
} from "../scripts/lib/compare.mjs";

const summary = (p95ByEndpoint, extra = {}) => ({
  test: "load",
  profile: "ci",
  thresholds: extra.thresholds ?? [],
  metrics: {
    http_req_failed: { type: "rate", values: { rate: extra.errorRate ?? 0 } },
    ...Object.fromEntries(
      Object.entries(p95ByEndpoint).map(([name, p95]) => [
        `http_req_duration{name:${name}}`,
        { type: "trend", values: { "p(95)": p95, avg: p95 / 2 } },
      ]),
    ),
  },
});

test("endpointOf extracts the name tag and ignores other metrics", () => {
  assert.equal(endpointOf("http_req_duration{name:GET /v1/wallets}"), "GET /v1/wallets");
  assert.equal(endpointOf("http_req_duration"), null);
  assert.equal(endpointOf("http_req_failed{name:GET /v1/wallets}"), null);
});

test("latencyTable maps endpoints to p95", () => {
  const table = latencyTable(summary({ "GET /a": 10, "POST /b": 20 }));
  assert.deepEqual(table, { "GET /a": 10, "POST /b": 20 });
});

test("no baseline: everything is new and the run passes", () => {
  const result = compare(summary({ "GET /a": 10 }), null);
  assert.equal(result.ok, true);
  assert.equal(result.hasBaseline, false);
  assert.equal(result.rows[0].verdict, "new");
});

test("a p95 that grew beyond tolerance and the absolute floor is a regression", () => {
  const result = compare(summary({ "GET /a": 100 }), summary({ "GET /a": 50 }));
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /GET \/a: p95 50.0ms -> 100ms \(\+100%\)/);
  assert.equal(result.rows[0].verdict, "regressed");
});

test("tiny absolute growth on a fast endpoint is noise, not a regression", () => {
  // 2ms -> 4ms is +100% but only +2ms, below the 5ms floor
  const result = compare(summary({ "GET /a": 4 }), summary({ "GET /a": 2 }));
  assert.equal(result.ok, true);
  assert.equal(result.rows[0].verdict, "same");
});

test("growth within tolerance is the same, big drops are improvements", () => {
  const result = compare(summary({ "GET /a": 110, "GET /b": 40 }), summary({ "GET /a": 100, "GET /b": 100 }));
  assert.equal(result.ok, true);
  assert.equal(result.rows.find((r) => r.endpoint === "GET /a").verdict, "same");
  assert.equal(result.rows.find((r) => r.endpoint === "GET /b").verdict, "improved");
});

test("tolerance is configurable", () => {
  const strict = compare(summary({ "GET /a": 110 }), summary({ "GET /a": 100 }), { tolerance: 0.05 });
  assert.equal(strict.ok, false);
});

test("error rate above the limit fails even without a baseline", () => {
  const result = compare(summary({ "GET /a": 10 }, { errorRate: 0.02 }), null);
  assert.equal(result.ok, false);
  assert.match(result.problems[0], /error rate 2.00% exceeds 1.00%/);
});

test("a failed k6 threshold in the current run is reported", () => {
  const current = summary(
    { "GET /a": 10 },
    { thresholds: [{ metric: "checks", expression: "rate>0.99", ok: false }] },
  );
  const result = compare(current, null);
  assert.equal(result.ok, false);
  assert.deepEqual(result.problems, ["threshold failed: checks rate>0.99"]);
});

test("baseline endpoints missing from the current run are ignored, new ones are listed", () => {
  const result = compare(summary({ "GET /new": 10 }), summary({ "GET /old": 10 }));
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.rows.map((r) => [r.endpoint, r.verdict]),
    [["GET /new", "new"]],
  );
});

test("renderTable produces a markdown table with one row per endpoint", () => {
  const result = compare(summary({ "GET /a": 100, "GET /b": 10 }), summary({ "GET /a": 50, "GET /b": 10 }));
  const table = renderTable(result);
  const lines = table.split("\n");
  assert.equal(lines.length, 4);
  assert.match(lines[2], /\| GET \/a \| 50.0 \| 100 \| \+100% \| 🔴 regressed \|/);
  assert.match(lines[3], /\| GET \/b \| 10.0 \| 10.0 \| \+0% \| ⚪ same \|/);
});

test("a baseline is binding only on the kind of machine it was recorded on", () => {
  const local = { recordedOn: { ci: false } };
  const ci = { recordedOn: { ci: true } };
  assert.equal(informationalReason(null, {}), "no baseline yet");
  assert.equal(informationalReason(local, {}), null);
  assert.equal(informationalReason(ci, { GITHUB_ACTIONS: "true" }), null);
  assert.match(informationalReason(local, { GITHUB_ACTIONS: "true" }), /recorded outside CI/);
  assert.match(informationalReason(ci, {}), /recorded in CI/);
  // an old baseline without the stamp counts as local
  assert.match(informationalReason({}, { GITHUB_ACTIONS: "true" }), /recorded outside CI/);
});
