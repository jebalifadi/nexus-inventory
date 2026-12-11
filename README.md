# Nexus

[![CI](https://github.com/jebalifadi/nexus-inventory/actions/workflows/ci.yml/badge.svg)](https://github.com/jebalifadi/nexus-inventory/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-0.4.0-6d28d9)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Inventory management for trading companies.** A company buys goods from suppliers in any
country, stores them and sells them wherever it decides. Nexus tracks every product from
purchase to sale, with its real cost and real profit.

![Nexus analytics page in dark mode](docs/screenshots/analytics-dark.png)

> **Status: finished at v0.4.0 (December 2026).** Phases 0 to 2 are done, and Phase 3 (Insight) is
> done except data import. The later phases in the [roadmap](#roadmap) are ideas for where Nexus
> could go next.

## The problem it solves

A small trader buys goods from suppliers at home and abroad (in the screenshots: olive oil, dates,
coffee and spices), pays for shipping and customs, and sells from two shops and to cafés and
restaurants, in more than one currency. A spreadsheet shows what came in and what went out, but not
what each piece really cost or whether a sale made money.

Nexus records every piece from the supplier to the customer. Shipping and other shared costs are
added to the cost of the pieces they belong to. Each sale is matched to its real cost, oldest stock
first. That gives the owner four honest figures for any period: **money invested, revenue, costs and
profit**.

## Features

**Stock and catalog**
- Catalog with owner-defined categories and fields (for example *Phones: Modell, Speicher, Farbe*)
- Stock tracked as individual **units** (serial numbers, IMEI) or **lots** (quantities), per location
- Write-offs: damaged or lost goods count as a loss

**Buying and selling**
- Purchases and shipments; shipping and customs are split across the pieces they carried
- Sales with several lines, full or partial payment, and money owed on both sides
- Warranty claims, returns and refunds

**Money**
- Several currencies, with the exchange rate frozen on each transaction, so old reports never change
- Hourly exchange rates from the Central Bank of Tunisia, or entered by hand
- Expenses, cash book and capital

**Insight**
- Dashboard: money invested, revenue, costs and profit for any period, compared with the period before
- Analytics: KPIs, a trend by day, week or month, sales by product, category, location, customer and
  supplier, supplier quality, stock by location and slow-moving stock
- Alerts for low stock, overdue payments and warranties about to end
- Each person can show, hide, reorder and resize the cards on a page

**Team and safety**
- Login with two roles: *owner* (changes everything) and *viewer* (sees everything, changes nothing)
- Append-only audit log of every change, and a trash to restore deleted records
- Daily automatic backups, with scripts to restore

**Web app**
- Light and dark themes
- English, Deutsch, Français and العربية, with the whole layout mirrored for Arabic (right to left).
  The menu, dashboard, analytics, alerts and settings are translated; the other screens are still
  in English.

## Screenshots

| Dashboard | New sale |
|---|---|
| ![Dashboard with money invested, revenue, costs and profit](docs/screenshots/dashboard.png) | ![New sale form with real cost and expected profit](docs/screenshots/new-sale.png) |
| **Inventory** | **Dashboard in Arabic (right to left)** |
| ![Inventory grouped by category and location](docs/screenshots/inventory.png) | ![Dashboard in Arabic, mirrored right to left](docs/screenshots/dashboard-ar.png) |

The full analytics page is in [docs/screenshots/analytics.png](docs/screenshots/analytics.png).
All screenshots show demo data for a food and grocery trader, made in a throwaway database
(see [Update the screenshots](#update-the-screenshots)).

## How it is built

```
React web app (Vite, TypeScript)
        │  REST + JSON, JWT login
        ▼
core-service (Spring Boot)  ── one application, split into modules:
        │   catalog · stock · purchase · shipment · sale · payment · warranty · writeoff
        │   cash · expense · fx · report · alert · layout · settings · security · audit · trash
        ▼
PostgreSQL  (schema managed by Flyway migrations)
```

**Design decisions and why**

| Decision | Why |
|---|---|
| Start as a modular monolith ([ADR-0001](docs/adr/0001-modular-monolith-first.md)) | Prove the business rules first. Modules talk only through public services, so they can become separate services later. |
| Money is a `BigDecimal` with its currency, never a floating-point number | Floating point loses cents. Every amount is rounded to its currency's decimals. |
| The exchange rate is stored on each transaction | A report from last month must show the same figures today, whatever the rate is now. |
| FIFO costing, with shipping and customs added to the pieces | Profit is only true when each sale knows what its pieces really cost. |
| Units and lots | A phone needs its own IMEI and warranty; a cable is just a quantity. |
| Reports are computed in the backend | The dashboard, analytics and alerts always show the same figures. |
| Audit log is append-only; deletes go to the trash | Nobody can quietly change the history, and mistakes can be undone. |
| Database changes only go forward (Flyway) | Every database can be rebuilt from scratch, and an upgrade never edits an old migration. |

**Quality**
- 83 backend tests against a real PostgreSQL started by Testcontainers
- 11 browser tests (Playwright) of a working day: login, purchase, sale, payment, write-off,
  dashboard and analytics
- GitHub Actions runs the backend tests, the frontend lint and build, and the browser tests on every
  pull request
- After the initial setup, every change went through a small pull request; versions are tagged
  and listed in the [changelog](CHANGELOG.md)

## Tech stack

Java 25 · Spring Boot 4.1 · PostgreSQL 18 · Flyway · Testcontainers · Docker · GitHub Actions ·
React 19 · TypeScript · Vite · Playwright

## Repository layout

```
nexus-inventory/
├── services/core-service/   Spring Boot backend
├── frontend/                React web app (Vite + TypeScript) and browser tests
├── scripts/                 Start, stop, backup, restore and screenshots
├── deploy/docker/           Docker Compose for local development
├── docs/                    Architecture decision records (adr/) and screenshots
└── .github/workflows/       CI pipeline
```

## Daily use (macOS)

One command starts everything and opens the app at <http://localhost:4173>:

```bash
scripts/start.sh      # database, backend and web app; makes the day's first backup
scripts/stop.sh       # stop the app (add --all to also stop the database)
```

You need Docker Desktop running, Java 25 and Node.js (see below). Logs are in `.run/`.

### Backups

`scripts/start.sh` saves a backup once a day, before the backend starts, so before any database
update. Backups go to `~/Documents/nexus-backups` and the newest 30 are kept.

```bash
scripts/backup.sh                         # save a backup now
scripts/restore.sh                        # list backups
scripts/restore.sh <file>                 # restore one (stop Nexus first; asks, and backs up the current data)
scripts/reset.sh                          # empty Nexus to start from the beginning (stop Nexus first; asks, backs up first)
```

Your data lives in a Docker volume. `docker compose down -v` deletes it for good, so copy the
backup folder somewhere safe (another disk or a cloud folder) from time to time.

## Run it locally for development (macOS)

You need **Java 25**, **Docker Desktop**, **Node.js 22+** (for the frontend) and **Git**. Check with:

```bash
java -version     # should say 25
docker --version
node --version    # 22 or newer; install with: brew install node
git --version
```

1. Start the database:

   ```bash
   cd deploy/docker
   docker compose up -d
   ```

2. Start the backend (first run downloads Gradle and the libraries, so it takes a few minutes):

   ```bash
   cd services/core-service
   ./gradlew bootRun
   ```

3. Open in your browser:
   - <http://localhost:8080/actuator/health> → `{"status":"UP"}`
   - <http://localhost:8080/api/v1/system/info> → the application name and its currencies

4. Start the frontend (in a second terminal, while the backend runs):

   ```bash
   cd frontend
   npm install       # first time only
   npm run dev
   ```

   Open <http://localhost:5173> and sign in. Locally the first owner is `owner` / `change-me-please`
   (see `NEXUS_OWNER_*` in `.env.example`). The dev server forwards `/api` calls to the backend on
   port 8080, so the backend needs no CORS setup.

5. Run the tests (Docker must be running, because the tests start their own PostgreSQL):

   ```bash
   cd services/core-service
   ./gradlew test
   ```

   For the frontend, `npm run build` type-checks and builds, and `npm run lint` checks the code.

6. Run the browser tests (login, purchase, sale, payment, write-off, dashboard). They start their own
   database, backend and web server, so your data and a running Nexus are not touched:

   ```bash
   cd frontend
   npx playwright install chromium   # first time only
   npm run test:browser
   ```

## Versions and upgrades

The current version is in `VERSION` and shown in Settings. [CHANGELOG.md](CHANGELOG.md) lists what
changed in each one, and every release has a Git tag such as `v0.4.0`.

To release: update `VERSION` and `CHANGELOG.md`, merge, then tag `main` and push the tag.

To upgrade, stop Nexus, run `scripts/backup.sh`, get the new code and run `scripts/start.sh`.

To go back to an earlier version, restore the backup made before the upgrade as well, because
database changes only go forward:

```bash
scripts/stop.sh
git checkout v0.2.0
scripts/restore.sh <backup made before the upgrade>
scripts/start.sh
```

## Environment variables

Copy `.env.example` to `.env` to override the local defaults; `scripts/start.sh` reads it. `.env` is never committed.

| Variable | Default (local only) |
|---|---|
| `DATABASE_URL` | `jdbc:postgresql://localhost:5432/nexus` |
| `DATABASE_USER` | `nexus` |
| `DATABASE_PASSWORD` | `nexus_dev_password` |
| `JWT_SECRET` | a local development secret |
| `NEXUS_OWNER_USERNAME` / `NEXUS_OWNER_PASSWORD` | `owner` / `change-me-please` (first start only) |
| `NEXUS_BACKUP_DIR` | `~/Documents/nexus-backups` |
| `NEXUS_BACKUP_KEEP` | `30` |
| `NEXUS_RATES_BANK_SYNC` | `true` with `scripts/start.sh`, otherwise `false`: hourly rates from the Central Bank of Tunisia |

## Database migrations

Schema changes are SQL files in `services/core-service/src/main/resources/db/migration`,
applied automatically by Flyway at startup. Never edit a migration that already ran; add a new one.

## Update the screenshots

The screenshots are made by a script. It fills a throwaway database with demo data, so your data
and a running Nexus are never touched:

```bash
scripts/screenshots.sh            # saves them to docs/screenshots
scripts/screenshots.sh --headed   # the same, in a visible browser window
```

## Roadmap

| Phase | Goal | Status |
|---|---|---|
| 0 · Foundations | Repository, backend skeleton, database, CI | ✅ Done |
| 1 · Core domain | Catalog, units and lots, purchases, sales, payments, FIFO, landed cost | ✅ Done |
| 2 · Frontend | React app for daily work | ✅ Done |
| 3 · Insight | Dashboard, analytics, exchange rates, alerts, import | ✅ Done, except import |
| 4 · DevOps | Containers for everything, full CI/CD | Next idea |
| 5 · Services | Extract services, events with RabbitMQ, API gateway | Idea |
| 6 · AI | Chat assistant with a local model that answers from live data | Idea |
| 7 · Kubernetes | Deployment, monitoring, load tests | Idea |

Still open from the finished phases: translating the remaining screens, two-step login with an
authenticator app, and importing data from a spreadsheet.

## License

[MIT](LICENSE) © 2026 Fadi Jebali
