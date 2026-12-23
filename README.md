# k6 Performance Testing

> **Performance testing a payments team can act on: seven workload models, SLOs as thresholds, a regression gate against a committed baseline, and a Grafana dashboard.**

[![CI](https://github.com/GeekingDEVIL/k6-performance-testing/actions/workflows/ci.yml/badge.svg)](https://github.com/GeekingDEVIL/k6-performance-testing/actions/workflows/ci.yml)
[![Reports](https://img.shields.io/badge/reports-GitHub%20Pages-0f172a?logo=githubpages)](https://geekingdevil.github.io/k6-performance-testing/)
[![k6](https://img.shields.io/badge/k6-2.4-7d64ff?logo=k6&logoColor=white)](https://grafana.com/docs/k6/latest/)
[![TypeScript](https://img.shields.io/badge/scripts-TypeScript-3178c6?logo=typescript&logoColor=white)](#design-decisions)
[![Grafana](https://img.shields.io/badge/dashboard-Grafana%20%2B%20Prometheus-f46800?logo=grafana&logoColor=white)](#live-dashboard)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)

<p align="center">
  <img src="docs/images/load-report.png" alt="k6 load test HTML report: PASSED, 28 of 28 thresholds met, per-endpoint latency table" width="920">
</p>
<p align="center"><em>Load profile: every threshold met, latency per endpoint against its SLO</em></p>

<table>
  <tr>
    <td align="center"><img src="docs/images/spike-report.png" alt="k6 spike test HTML report: PASSED, 27 of 27 thresholds met" width="920"><br><em>Spike profile: the sandbox absorbs a 10x burst and recovers within the SLO</em></td>
  </tr>
</table>

Performance testing done the way a payments team would need it: seven workload models (smoke, load, stress,
spike, soak, breakpoint, and a **correctness-under-concurrency** test for idempotency), SLOs expressed as
per-endpoint k6 thresholds, a regression gate that compares every load run with a committed baseline, HTML and
JUnit reports published to GitHub Pages, and a Compose lab that streams live metrics into a provisioned Grafana
dashboard.

The system under test is the [fintech-payments-sandbox](https://github.com/GeekingDEVIL/fintech-payments-sandbox),
a FastAPI payments API with wallets, deposits, payouts, idempotency keys and signed webhooks. Point `BASE_URL`
at any deployment of it; CI starts one on PostgreSQL for every run.

## At a glance

| | |
| --- | --- |
| **What** | k6 scripts in TypeScript against the fintech-payments-sandbox: smoke, load, stress, spike, soak, breakpoint and correctness-under-concurrency |
| **Key numbers** | 7 workload models, 2 traffic profiles, per-endpoint p95 and error-rate SLOs, 28/28 thresholds green on load, 2 sandbox defects found under load |
| **Stack** | k6 2.4 · TypeScript · Prometheus remote write · Grafana · GitHub Actions |
| **What it proves** | Open-model arrival rates, thresholds that fail the pipeline, a baseline comparison that flags a 25% regression, an idempotency test that hammers one key |
| **Run it** | `make smoke`, `make load`, `make compare` |

## Contents

- [What the suite found](#what-the-suite-found)
- [Architecture](#architecture)
- [Workload models](#workload-models)
- [SLOs as thresholds](#slos-as-thresholds)
- [Running it](#running-it)
- [CI](#ci)
- [Design decisions](#design-decisions)
- [Layout](#layout)
- [Author](#author)
- [Part of the QA engineering portfolio](#part-of-the-qa-engineering-portfolio)
- [License](#license)

## What the suite found

Writing load tests against a real service is only interesting when they find something. This suite found two
defects in the sandbox before a single line of documentation was written:

| Finding                                                | Test       | Symptom                                                                                                                                                                                              | Fix (in the sandbox)                                                 |
| ------------------------------------------------------ | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Connection pool exhaustion turned overload into a hang | spike      | SQLAlchemy's default pool (5 + 10 overflow, 30 s wait) was shallower than Starlette's 40 request threads; every request waited 30 s, the health check stopped answering, the service never recovered | Pool sized to the thread pool, 5 s wait, configurable `SANDBOX_DB_*` |
| Schema-creation race with several workers              | breakpoint | `uvicorn --workers 2` on PostgreSQL: both workers ran `create_all`, the loser crashed on a duplicate key in `pg_type`, uvicorn stopped the whole server mid-test                                     | Retry `create_all` once; the winner's schema is complete             |

## Architecture

```mermaid
flowchart LR
  subgraph Suite["k6 suite (TypeScript, run natively by k6)"]
    direction TB
    T["src/tests/*.ts<br/>one file per workload model"] --> W["config/workloads.ts<br/>scenarios, ci vs full profile"]
    T --> S["config/thresholds.ts<br/>SLOs per endpoint"]
    T --> J["lib/journeys.ts<br/>browse · deposit · payout · idempotent burst"]
    J --> C["lib/client.ts<br/>tagged requests, checks, business_errors"]
    T --> H["lib/summary.ts<br/>handleSummary → JSON · HTML · JUnit"]
  end
  SETUP["setup(): provision tenants<br/>(admin key, once)"] --> SUT
  C -->|"HTTP, X-API-Key per tenant"| SUT[("fintech-payments-sandbox<br/>FastAPI + PostgreSQL")]
  C -. "-o experimental-prometheus-rw" .-> P[(Prometheus)] --> G["Grafana dashboard<br/>(provisioned)"]
  H --> R["reports/<test>.html<br/>-summary.json · -junit.xml"]
  R --> B["scripts/compare-baseline.mjs<br/>p95 vs baselines/load.json"]
  R --> M["scripts/summary-to-markdown.mjs<br/>GitHub job summary"]
  R --> PAGES["scripts/build-site.mjs<br/>GitHub Pages, last 50 runs"]
```

## Workload models

Every test ships two profiles. `ci` fits a pull-request build (each test under two minutes) and is calibrated to
the sandbox on a GitHub runner; `full` is the shape you would run against a staging deployment. Select with
`PROFILE=full`.

| Test          | Question it answers                                              | Executor                                                            | `ci` shape           | `full` shape            | Thresholds                                                             |
| ------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------- | ----------------------- | ---------------------------------------------------------------------- |
| `smoke`       | Is the service and the suite healthy enough to spend load on?    | constant-vus                                                        | 1 VU, 20 s           | 1 VU, 1 min             | strict SLOs                                                            |
| `load`        | Does the expected traffic mix meet the SLOs?                     | 3 × ramping-arrival-rate (60 % browse, 20 % deposits, 20 % payouts) | 12 it/s, 70 s        | 40 it/s, 8 min          | strict SLOs + e2e flow p95 + no dropped iterations                     |
| `stress`      | How does it degrade well past the expected peak?                 | ramping-arrival-rate in steps                                       | 6→18 it/s            | 50→300 it/s             | SLOs ×3, errors < 5 %                                                  |
| `spike`       | Does it survive a burst and recover?                             | ramping-arrival-rate                                                | 1→15→1 it/s          | 5→150→5 it/s            | SLOs ×4 during the burst, **strict SLOs in the recovery phase**        |
| `soak`        | Does anything drift over time?                                   | constant-vus                                                        | 3 VUs, 1 min         | 10 VUs, 30 min          | SLOs ×1.5                                                              |
| `breakpoint`  | Where does it break?                                             | ramping-arrival-rate, `abortOnFail`                                 | 2→60 it/s over 1 min | 10→600 it/s over 10 min | aborts at 5 % errors or p95 > 1.5 s; the rate at abort is the capacity |
| `idempotency` | Does one key create exactly one payout under concurrent retries? | constant-arrival-rate, 5-way `http.batch`                           | 4 bursts/s, 30 s     | 10 bursts/s, 2 min      | `idempotency_duplicates_created == 0`                                  |

Open models (arrival rate) are used wherever the question is "what happens at N requests per second": they keep
applying load when the service slows down, the way real clients do. Closed models (VUs) are used for smoke and
soak, where steady bounded concurrency is the point.

## SLOs as thresholds

Every request carries a `name` tag of the form `METHOD /templated/path` (never an id), so thresholds can be set
per endpoint with bounded cardinality. The budgets live in one place, `src/config/thresholds.ts`:

| Endpoint                                                                    |                                                              p95 |    p99 |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------: | -----: |
| `GET /health`                                                               |                                                            50 ms | 100 ms |
| `GET /v1/me`, `GET /v1/payouts/{id}`                                        |                                                           150 ms | 300 ms |
| `GET /v1/wallets`                                                           |                                                           200 ms | 400 ms |
| `POST /v1/wallets`                                                          |                                                           250 ms | 500 ms |
| `POST /v1/deposits`, `GET /v1/transactions`, confirm / complete simulations |                                                           300 ms | 600 ms |
| `POST /v1/payouts`                                                          |                                                           400 ms | 800 ms |
| Overall                                                                     | `http_req_failed < 1 %`, `checks > 99 %`, `business_errors == 0` |        |

`business_errors` counts responses that were neither the expected success nor an expected, asserted client
error. `http_req_failed` alone would hide a 200 with the wrong body and would flag a 409 that the idempotency test
wants to see; the suite tells k6 which statuses are expected per request so both metrics stay honest.

## Running it

```bash
npm ci                          # lint, types and the Node tooling; k6 itself needs no build step
scripts/start-sandbox.sh        # clones the sandbox into .sandbox/, installs it, serves on :8000
npm run k6:smoke                # or k6:load, k6:stress, k6:spike, k6:soak, k6:breakpoint
scripts/run.sh idempotency ci   # any test, any profile
PROFILE=full scripts/run.sh load
```

Reports land in `reports/`: `<test>.html` (self-contained, no CDN), `<test>-summary.json` (compact, used by the
tooling) and `<test>-junit.xml` (one test case per threshold, so CI shows thresholds as tests).

| Variable          | Default                 | Meaning                                                           |
| ----------------- | ----------------------- | ----------------------------------------------------------------- |
| `BASE_URL`        | `http://127.0.0.1:8000` | System under test                                                 |
| `ADMIN_KEY`       | sandbox default         | Used once in `setup()` to provision tenants; never sent by VUs    |
| `PROFILE`         | `ci`                    | `ci` or `full`                                                    |
| `MERCHANTS`       | `5`                     | Tenants provisioned; VUs are spread across them round-robin       |
| `K6_EXTRA_ARGS`   |                         | Anything extra for `k6 run`, e.g. `-o experimental-prometheus-rw` |
| `K6_DEBUG_ERRORS` |                         | Set to log the body of every unexpected response                  |

### Regression gate

```bash
node scripts/compare-baseline.mjs load            # exit 1 if any endpoint's p95 grew > 25 % (and > 5 ms)
node scripts/compare-baseline.mjs load --update   # accept the current numbers as the new baseline
```

The baseline is a committed `baselines/load.json`, so a change in the numbers is a reviewed diff, not a
surprise. Two rules keep the gate honest:

- **Noise floor.** Growth under 5 ms is ignored: a 2 ms endpoint that becomes 4 ms is noise, not a regression.
- **Same hardware only.** `--update` stamps the baseline with where it was recorded. A baseline recorded on a
  laptop is informational in CI (the table is printed, the job stays green), and vice versa. To make the CI gate
  binding, download the `k6-report-load` artifact from a green run and commit it with
  `REPORTS_DIR=<artifact dir> node scripts/compare-baseline.mjs load --update`.

The comparison logic is pure and unit-tested (`npm test`).

### Live dashboard

```bash
docker compose up -d sandbox prometheus grafana
docker compose run --rm k6 load full          # streams metrics with experimental-prometheus-rw
open http://localhost:3000                    # Performance / k6 Performance (anonymous viewer)
```

The dashboard is provisioned from `grafana/dashboards/k6-performance.json`: VUs, request rate and p95 by
endpoint, error and business-error rates, end-to-end flow latency, the idempotency counters and dropped
iterations, all filtered by `testid`.

### Docker

```bash
docker build -t k6-performance-testing .
docker run --rm --network host -e BASE_URL=http://127.0.0.1:8000 -e ADMIN_KEY=... \
  -v "$PWD/reports:/suite/reports" k6-performance-testing smoke ci
```

## CI

| Job         | What it does                                                                                                                                                     |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| static      | `tsc --noEmit` against `@types/k6`, ESLint (typescript-eslint), Prettier, `node --test` for the tooling                                                          |
| plan        | picks the tests: `smoke load idempotency` on push and PR; `stress spike soak breakpoint` weekly; anything on dispatch, optionally against an external `base_url` |
| k6 \<test\> | PostgreSQL service, sandbox on two workers, `scripts/run.sh`, baseline comparison (load), Markdown job summary, JUnit to the Checks tab, reports as artifacts    |
| docker      | builds the image and runs the smoke test from it against the host                                                                                                |
| pages       | merges the run's reports into the GitHub Pages site with the previous 49 runs                                                                                    |

The breakpoint test is expected to abort on its thresholds (exit code 99); `scripts/run.sh` turns that into a
pass because the abort point _is_ the result.

## Design decisions

- **TypeScript without a bundler.** k6 ≥ 1.0 runs TypeScript natively, so there is no webpack/esbuild step, no
  `dist/`, and `tsc --noEmit` with `@types/k6` is the type check. The only globals k6 provides that the typings
  do not are declared in `src/types/globals.d.ts`.
- **One place for each thing.** Environment in `config/env.ts` (the only reader of `__ENV`), SLOs in
  `config/thresholds.ts`, load shapes in `config/workloads.ts`, metrics in `lib/metrics.ts`. A test file is a
  few lines wiring them together.
- **Templated `name` tags.** Per-endpoint thresholds and dashboards need bounded cardinality; URLs with ids
  would create a series per resource. The client takes the template name explicitly rather than guessing it
  from the URL.
- **Expected statuses are declared per request.** `http.expectedStatuses` for the idempotency burst and the
  `expect` list in the client make k6's `http_req_failed` agree with the test's intent, so a 409 is a correct
  answer there and a failure everywhere else.
- **Provisioning happens in `setup()`, with the admin key.** VUs never hold the admin key, and the measured
  endpoints are exactly the ones real merchants call. Tenants are funded with large balances so a payout never
  fails for funds during a run.
- **Degrade, do not crash.** The client returns `null` instead of throwing on a bad body, flows stop early, and
  every request has a 10 s timeout. An overloaded service produces failed checks and `business_errors`, which
  the thresholds judge, instead of a storm of script exceptions that hide the real signal.
- **Self-contained reports.** `handleSummary` writes HTML with inline CSS and no remote imports, JSON in a
  compact shape (not k6's full tree) that the baseline, Markdown and site tooling share, and JUnit so CI's Checks
  tab lists every threshold as a test.
- **Pure tooling, unit-tested.** The baseline comparison and Markdown rendering are pure modules under
  `scripts/lib/` with `node:test` coverage; the CLIs in `scripts/` only do I/O.
- **Honest capacity numbers.** The `ci` shapes were calibrated by running the breakpoint test against the
  sandbox and reading where it broke, not chosen to look impressive. The `full` shapes are documented as a model
  for a real deployment and are run only on demand.

## Layout

```
src/config/        env.ts · thresholds.ts · workloads.ts
src/lib/           client.ts · journeys.ts · setup.ts · metrics.ts · summary.ts · harness.ts · data.ts · time.ts
src/tests/         smoke · load · stress · spike · soak · breakpoint · idempotency
scripts/           run.sh · start-sandbox.sh · compare-baseline.mjs · summary-to-markdown.mjs · build-site.mjs · lib/
baselines/         load.json (committed regression baseline)
grafana/           provisioning/ · dashboards/k6-performance.json · prometheus.yml
test/              node:test unit tests for the tooling
```

## Author

**Akash Jadon** · SDET / QA Automation Engineer · Greater Noida (Delhi NCR), India

[![LinkedIn](https://img.shields.io/badge/LinkedIn-akash--jadon-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/akash-jadon-708aa3144)
[![GitHub](https://img.shields.io/badge/GitHub-GeekingDEVIL-181717?logo=github&logoColor=white)](https://github.com/GeekingDEVIL)

Four-plus years owning end-to-end quality for fintech and crypto payment platforms (a self-hosted stablecoin payments
product, a crypto and NFT marketplace), five-plus in tech: UI, API, mobile and webhook automation with Playwright,
Selenium, Appium and Rest Assured, the CI pipelines and reports around them, and lately LLM safety evaluation. This
portfolio is how I work: every suite targets a real system, finds real defects, and ships with its pipeline and its report.

## Part of the QA engineering portfolio

Fifteen repositories, one system under test, one way of working. Each suite is built to find real defects and ships with its pipeline and its report.

| Area | Repository | What it shows |
| --- | --- | --- |
| UI & BDD | [hrm-hybrid-test-framework](https://github.com/GeekingDEVIL/hrm-hybrid-test-framework) | Selenium 4 + Rest Assured + Cucumber/TestNG hybrid suite on OrangeHRM, Allure with history in CI |
| UI & BDD | [hrm-playwright-bdd-framework](https://github.com/GeekingDEVIL/hrm-playwright-bdd-framework) | Playwright + TypeScript + Cucumber BDD suite: UI, API and hybrid flows, traces on failure |
| UI & BDD | [mobile-appium-framework](https://github.com/GeekingDEVIL/mobile-appium-framework) | One screen model, two drivers: Android emulator, iOS simulator and device farms from one suite |
| UI & BDD | [selenium-grid-k8s-pipeline](https://github.com/GeekingDEVIL/selenium-grid-k8s-pipeline) | Selenium Grid on Kubernetes, nodes from zero with KEDA, timing-balanced shards, merged Allure |
| UI & BDD | [accessibility-visual-regression](https://github.com/GeekingDEVIL/accessibility-visual-regression) | axe + keyboard + ARIA + visual baselines, every check paired with a broken twin that must fail |
| System under test | [fintech-payments-sandbox](https://github.com/GeekingDEVIL/fintech-payments-sandbox) | Payments backend built to be tested: ledger, idempotency keys, signed webhooks, fault injection |
| API & integration | [payments-api-automation](https://github.com/GeekingDEVIL/payments-api-automation) | 143 pytest tests, in-process webhook receiver, contract checks against the live OpenAPI document |
| API & integration | [contract-testing-pact](https://github.com/GeekingDEVIL/contract-testing-pact) | Consumer-driven contracts with Pact, a broker and can-i-deploy in CI, WireMock for the vendor |
| API & integration | [webhook-testing-toolkit](https://github.com/GeekingDEVIL/webhook-testing-toolkit) | TypeScript library + CLI that tests both sides of a webhook: Stripe, GitHub and Standard Webhooks signatures |
| API & integration | [api-security-testing](https://github.com/GeekingDEVIL/api-security-testing) | OWASP API Top 10 checks against a hardened target and a vulnerable twin, Schemathesis fuzzing |
| Performance & data | **k6-performance-testing** (this repo) | Seven workload models, SLOs as thresholds, baseline regression gate, Grafana dashboard |
| Performance & data | [database-testing-testcontainers](https://github.com/GeekingDEVIL/database-testing-testcontainers) | PostgreSQL ledger tests on three majors: migrations, constraints, races, query plans, reconciliation |
| AI quality | [llm-eval-harness](https://github.com/GeekingDEVIL/llm-eval-harness) | 61-case safety and accuracy eval with a regression gate, run offline in CI with fake personas |
| Process & tooling | [qa-engineering-playbook](https://github.com/GeekingDEVIL/qa-engineering-playbook) | Strategy, risk-based plan, traceability, bug reports and metrics, generated from one CSV source |
| Process & tooling | [test-automation-toolkit](https://github.com/GeekingDEVIL/test-automation-toolkit) | The same test helpers in TypeScript and Python, held equal by a golden parity file |

All repositories: <https://github.com/GeekingDEVIL?tab=repositories>

## License

MIT
