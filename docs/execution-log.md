# Execution & Validation Log

> Chronological record of everything implemented in the project, along with how each milestone was verified.

## Log Entries

### Entry 0 — Documentation Folder Initialized
- **Date:** 2026-12-05
- **Summary:** Created the dedicated `docs/` folder with initial template files.
- **Validation:** Verified directory structure and file creation inside `docs/`.

### Entry 1 — Phase 1: Workspace Inspection, Folder Structure & Core Documentation
- **Date:** 2026-12-05
- **Summary:**
  - Inspected workspace and audited installed tools (`Node.js v24.12.0`, `npm 11.6.2`, `npx 11.6.2`, `pnpm 9.15.9`, `Python 3.10.8`; `psql`/PostgreSQL and `docker` not detected; `git` restricted in sandbox).
  - Created the complete 28-directory full-stack folder hierarchy (`src/backend`, `src/frontend`, `tests`, `.github`, `configs`, `data`, `docs`, `images`, `outputs`, `scripts`).
  - Created root files: `.env.example`, `.gitignore`, `LICENSE`, `README.md`, `package.json`.
  - Created/populated Phase 1 documentation in `docs/`: `ARCHITECTURE.md`, `PHASE1_SETUP.md`, `DATABASE_DESIGN.md`, `API_DOCUMENTATION.md`, `SECURITY.md`, `USER_GUIDE.md`, and updated `docs/README.md`.
- **Constraints Respected:** No dependencies installed, no application code written, no real secrets exposed, no existing files deleted.
- **Validation:** Verified full directory tree, root file presence, JSON syntax of `package.json`, `.gitignore` exclusion of `.env`, and absence of `node_modules/`.

### Entry 2 — Phase 1 Final Documentation Corrections
- **Date:** 2026-12-05
- **Summary:**
  - Standardized authentication architecture across `docs/API_DOCUMENTATION.md`, `docs/SECURITY.md`, `docs/ARCHITECTURE.md`, and `README.md` to use JWT stored in secure `HttpOnly` cookies (`SameSite`, `Secure` in production), CSRF protection for state-changing requests, and explicit prohibition of `localStorage`/`sessionStorage` token storage (removed conflicting `Bearer` header convention).
  - Standardized `docs/architecture.md` filename to `docs/ARCHITECTURE.md` via two-step NTFS rename and updated all documentation references.
- **Validation:** Verified exact filename casing (`ARCHITECTURE.md`), validated all markdown links, confirmed zero conflicting `Bearer` conventions, and re-verified all Phase 1 guardrails.

### Entry 3 — Phase 2: Database Design & Prisma Setup
- **Date:** 2026-12-05
- **Summary:**
  - Inspected host environment: confirmed `Node v24.12.0`, `npm 11.6.2`, and verified PostgreSQL is **not** installed or running on port `5432` (did not switch to SQLite or fake a connection).
  - Created `src/backend/package.json` with minimal dependencies (`@prisma/client`, `dotenv`, devDependency `prisma`) and added root Prisma scripts in `package.json`.
  - Authored `src/backend/prisma/schema.prisma` covering all 5 entities (`User`, `Category`, `Transaction`, `Budget`, `RecurringExpense`) with strict user isolation, `DECIMAL(14,2)` money types, `DECIMAL(18,8)` exchange rates, `INR` default currency, multi-currency conversion safety (nullable `exchangeRate`/`convertedAmount`, never defaulting to `1`), and refund/negative-adjustment semantics (`TransactionKind` + self-relation).
  - Created `src/backend/src/config/env.js` (safe `.env` loader, `DATABASE_URL` PostgreSQL validation, password masking) and `src/backend/src/config/db.js` (lazy singleton `PrismaClient` + explicit connectivity probe).
  - Updated `.env.example`, `docs/DATABASE_DESIGN.md`, `docs/ARCHITECTURE.md`, `docs/PHASE1_SETUP.md`, and `docs/README.md`.
- **Migrations:** Not created (waiting for PostgreSQL installation and user approval).
- **Validation:** Validated Prisma schema (`prisma validate`), generated Prisma Client (`prisma generate`), and verified schema properties, monetary types, relationships, and `env.js`/`db.js` error & masking behavior via automated checks.

### Entry 4 — Phase 2 Final Schema Review (Composite FKs, Budget NULL Uniqueness & SQL CHECK Constraints)
- **Date:** 2026-12-05
- **Summary:**
  - Hardened `src/backend/prisma/schema.prisma` with composite `@@unique([id, userId])` keys on `Category`, `RecurringExpense`, and `Transaction`, and composite foreign keys (`[categoryId, userId]`, `[recurringExpenseId, userId]`, `[parentTransactionId, userId]`) with `onDelete: NoAction` so PostgreSQL enforces same-user isolation at the database level.
  - Made `Budget.categoryId` nullable to support both category-specific budgets and a single overall uncategorized monthly budget per user.
  - Documented the exact initial PostgreSQL migration SQL in `docs/DATABASE_DESIGN.md`: partial unique index (`WHERE "category_id" IS NULL`) for budget NULL uniqueness plus 14 financial & integrity `CHECK` constraints covering months, years, positive amounts, refund/adjustment signs, self-parent prevention, and exchange-rate rules.
- **Validation:** Re-ran `prisma validate`, `prisma generate`, offline `prisma migrate diff` DDL inspection, and programmatic DMMF verification of all composite FKs, unique keys, nullable budget support, and Phase 2 guardrails.

### Entry 5 — Pre-Migration Category Archiving & Deletion Policy Update
- **Date:** 2026-12-05
- **Summary:**
  - Added `isArchived Boolean @default(false) @map("is_archived")` to `Category` in `src/backend/prisma/schema.prisma` and updated `Category` index from `[userId, type]` to `[userId, type, isArchived]`, preserving `[userId, name, type]`, `RecurringExpense.isActive`, and all 5 composite FKs with `onDelete: NoAction`.
  - Updated `docs/DATABASE_DESIGN.md` and `docs/API_DOCUMENTATION.md` with Category archive/restore/delete rules and RecurringExpense deactivate/delete rules, removing the old transaction-unlinking note while preserving all SQL `CHECK` constraints and the budget partial unique index.
- **Validation:** Ran `prisma validate`, `prisma generate`, and programmatic DMMF + documentation consistency checks. No database or migration created yet.

### Entry 6 — Initial PostgreSQL Migration Applied & Phase 3 Backend Foundation + Authentication
- **Date:** 2026-12-05
- **Summary:**
  - Verified PostgreSQL 17.12 (`smart_expense_tracker`, `public`), created and applied the initial migration (`20261205064511_init` with all 5 tables, 4 enums, 9 foreign keys, 15 `CHECK` constraints, and budget partial unique index).
  - Installed minimal backend dependencies (`express`, `cors`, `cookie-parser`, `bcrypt`, `jsonwebtoken`, `zod`) in `src/backend/`.
  - Implemented Express backend foundation (`app.js`, `server.js`, `env.js` auth config, `AppError`, consistent JSON response helpers, `errorHandler`, `GET /api/health`).
  - Implemented cookie-based JWT authentication + double-submit CSRF protection (`GET /api/auth/csrf-token`, `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, reusable `requireAuth` middleware, strict Zod validation, `bcrypt` hashing).
  - Replaced local placeholder `JWT_SECRET` in `src/backend/.env` with a 64-byte cryptographically random secret without modifying `DATABASE_URL` or printing credentials.
  - Created isolated automated backend test suite (`tests/backend/auth.test.js`) and updated `docs/API_DOCUMENTATION.md` and `docs/SECURITY.md`.
- **Validation:** All 9 automated tests in `tests/backend/auth.test.js` passed (`0` failures; all synthetic test users cleaned up afterward); `prisma validate` and `prisma migrate status` passed cleanly.

### Entry 7 — Phase 3 Step 1 Focused Security Review
- **Date:** 2026-12-05
- **Summary:**
  - Audited JWT expiration, `access_token` vs `csrf_token` cookie attributes, CSRF/Origin handling, bcrypt password byte limit, and stateless logout behavior directly against backend source files.
  - Fixed UTF-8 byte-length validation in `src/backend/src/validators/auth.validator.js` (`Buffer.byteLength(password, 'utf8') <= 72` instead of character-only `.max(72)`).
  - Hardened `src/backend/src/middleware/auth.js` (explicit numeric `exp` claim check) and `src/backend/src/middleware/csrf.js` (normalized `Origin` parsing + untrusted `Referer` fallback rejection).
  - Documented stateless logout behavior (clears browser cookie without server-side revocation) and 72-byte UTF-8 bcrypt limit in `docs/SECURITY.md`.
  - Expanded `tests/backend/auth.test.js` with focused tests for expired/no-`exp` JWT rejection, JS-readable `csrf_token` vs `HttpOnly` `access_token`, unequal-length/missing/mismatched CSRF tokens, `Origin: null` and untrusted `Referer`, >72 UTF-8 byte passwords, and matching logout `Set-Cookie` clearing attributes.
- **Validation:** All 11 automated backend tests passed (`0` failures, `0` leftover test users); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed.

### Entry 8 — Phase 3 Step 2: Categories API
- **Date:** 2026-12-05
- **Summary:**
  - Extended `src/backend/src/middleware/validate.js` with `validateParams` and Express-5-safe `validateQuery` (`req.validatedQuery`).
  - Implemented Categories API (`src/backend/src/validators/category.validator.js`, `src/backend/src/services/category.service.js`, `src/backend/src/controllers/category.controller.js`, `src/backend/src/routes/category.routes.js`, mounted in `routes/index.js`): `GET /api/categories`, `POST /api/categories`, `GET /api/categories/:id`, `PATCH /api/categories/:id`, `PATCH /api/categories/:id/restore`, `DELETE /api/categories/:id`.
  - Enforced strict `req.user.id` scoping via composite `[id, userId]` ownership lookups, case-insensitive duplicate checks per `(userId, type)`, archive-when-referenced (transactions/budgets/recurring expenses) vs. physical-delete-when-unused behavior, and history preservation.
  - Added `tests/backend/categories.test.js`, updated `src/backend/package.json` test glob (`../../tests/backend/*.test.js`), and updated `docs/API_DOCUMENTATION.md`.
- **Validation:** Full backend test suite passed (`20 / 20` tests across `auth.test.js` and `categories.test.js`, `0` failures, `0` leftover synthetic DB records); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed cleanly.

### Entry 9 — Phase 3 Step 2 Edge-Case Verification (RecurringExpense Reference & Concurrency)
- **Date:** 2026-12-05
- **Summary:**
  - Verified `category.service.js` already checks `recurringExpense.count` before physical deletion and added an isolated automated test in `tests/backend/categories.test.js` proving a category referenced only by a `RecurringExpense` is archived (`isArchived = true`) while the recurring expense stays unchanged.
  - Added a simultaneous identical-case `POST /api/categories` concurrency test (`[201, 409]`) and audited case-variant concurrency: confirmed exact-case uniqueness is database-enforced via `(user_id, name, type)`, whereas case-variant uniqueness (`"Utilities"` vs `"utilities"`) is currently application-level only (`findFirst` `mode: 'insensitive'`) and would require a future `LOWER("name")` functional unique index migration for strict DB-level concurrency guarantees.
- **Validation:** Full backend test suite passed (`22 / 22` tests, `0` failures, `0` leftover records); `prisma validate`, `prisma migrate status`, and JS syntax checks passed cleanly.

### Entry 10 — Case-Insensitive Category Uniqueness Migration (`LOWER(name)`)
- **Date:** 2026-12-05
- **Summary:**
  - Inspected live `categories` indexes and confirmed `0` conflicting rows and a clean database.
  - Added and applied custom SQL Prisma migration `src/backend/prisma/migrations/20261205071030_category_case_insensitive_unique/migration.sql` creating `CREATE UNIQUE INDEX "categories_user_id_lower_name_type_key" ON "categories" ("user_id", LOWER("name"), "type");` while keeping `categories_user_id_name_type_key` and `schema.prisma` unchanged.
  - Verified directly that violations of `categories_user_id_lower_name_type_key` throw Prisma `P2002`, already handled as HTTP `409` in `category.service.js`.
  - Added simultaneous case-variant concurrency (`"Utilities"` vs `"utilities"`), direct `P2002`, cross-user, and cross-type tests to `tests/backend/categories.test.js` and documented the functional index in `docs/DATABASE_DESIGN.md`.
- **Validation:** Full backend test suite passed (`23 / 23` tests, `0` failures, `0` leftover DB rows); `prisma validate`, `prisma migrate status` (`2 migrations`, up to date), PostgreSQL `pg_indexes` check, and JS syntax checks all passed.

### Entry 11 — Phase 3 Step 3: Transactions API
- **Date:** 2026-12-05
- **Summary:**
  - Implemented Transactions API (`src/backend/src/validators/transaction.validator.js`, `src/backend/src/services/transaction.service.js`, `src/backend/src/controllers/transaction.controller.js`, `src/backend/src/routes/transaction.routes.js`, mounted in `routes/index.js`): `GET /api/transactions`, `POST /api/transactions`, `GET /api/transactions/:id`, `PATCH /api/transactions/:id`, `DELETE /api/transactions/:id`.
  - Extended `src/backend/src/middleware/errorHandler.js` with sanitized handling for Prisma `P2003` (`409`) and `P2004` / PostgreSQL `23514` CHECK violations (`400`).
  - Enforced exact decimal string inputs, `Prisma.Decimal`-only arithmetic, multi-currency conversion rules (never inventing FX rates), `STANDARD`/`REFUND`/`ADJUSTMENT` sign rules, strict `req.user.id` ownership across `Transaction`, `Category` (unarchived + type match), `RecurringExpense` (`EXPENSE` only), and `parentTransaction`, and parent/child delete protection.
  - Added comprehensive isolated test suite `tests/backend/transactions.test.js` and updated `docs/API_DOCUMENTATION.md`.
- **Validation:** Full backend test suite passed (`33 / 33` tests across `auth.test.js`, `categories.test.js`, `transactions.test.js`, `0` failures, `0` leftover DB rows); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed cleanly.

### Entry 12 — Phase 3 Step 3 Financial-Integrity Review (Cumulative Refund Protection & Concurrency)
- **Date:** 2026-12-05
- **Summary:**
  - Hardened `src/backend/src/services/transaction.service.js` with cumulative refund protection using `Prisma.Decimal`: `REFUND` transactions now require a user-owned `STANDARD EXPENSE` parent, reject cross-currency refunds lacking valid converted amounts in a shared `baseCurrency`, serialize concurrent refund writes with PostgreSQL `SELECT ... FOR UPDATE` row locks inside `prisma.$transaction`, and re-validate both refund caps and parent-expense child-refund coverage on `PATCH`.
  - Confirmed and documented inclusive `[startDate, endDate]` date boundaries and `startDate > endDate` rejection in `docs/API_DOCUMENTATION.md`.
  - Added focused tests in `tests/backend/transactions.test.js` covering invalid parent kinds, exact remaining boundary, over-refund rejection, multiple partial refunds, `PATCH` refund/parent/reparent checks, currency mismatch & FX-converted refunds, 3-way simultaneous concurrent refund serialization (`[201, 400, 400]`), and inclusive/invalid date ranges.
- **Validation:** Complete backend test suite passed (`37 / 37` tests, `0` failures, `0` leftover DB records); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed cleanly.

### Entry 13 — Phase 3 Step 3 Date-Range Filtering Review & Cleanup
- **Date:** 2026-12-05
- **Summary:**
  - Confirmed `transactions.transaction_date` is PostgreSQL `DATE` (`@db.Date`) with no time-of-day component.
  - Kept the inclusive calendar-date query strategy in `src/backend/src/services/transaction.service.js` using UTC-midnight `Date` boundaries (`gte: parseUtcDate(startDate)`, `lt: parseUtcNextDayStart(endDate)`).
  - Updated `tests/backend/transactions.test.js`, `docs/API_DOCUMENTATION.md`, and this log entry to accurately reflect PostgreSQL `DATE` calendar-date behavior (verifying inclusion of requested start/end calendar dates, exclusion of preceding/following calendar dates, year-end rollover `2025-12-31` -> `2026-01-01`, inverted ranges, and invalid calendar dates without implying time-of-day storage).
- **Validation:** Complete backend test suite passed (`37 / 37` tests, `0` failures, `0` leftover DB records); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed.

### Entry 14 — Phase 3 Step 4: Budgets API
- **Date:** 2026-12-05
- **Summary:**
  - Implemented Budgets API (`src/backend/src/validators/budget.validator.js`, `src/backend/src/services/budget.service.js`, `src/backend/src/controllers/budget.controller.js`, `src/backend/src/routes/budget.routes.js`, mounted in `routes/index.js`): `GET /api/budgets`, `POST /api/budgets`, `GET /api/budgets/:id`, `PATCH /api/budgets/:id`, `DELETE /api/budgets/:id`.
  - Supported monthly budgets (`month` 1–12, `year` 2000–2100) for both category-specific `EXPENSE` categories and overall uncategorized budgets (`categoryId = null`), with `?month`, `?year`, `?categoryId`, and `?scope` filters, strict `req.user.id` isolation, and duplicate protection (handling `P2002` from both categorized unique constraint and uncategorized partial unique index -> `409`).
  - Implemented exact `Prisma.Decimal` spending summaries (`limitAmount`, `spentAmount`, `remainingAmount`, `percentageUsed`, `isAlertThresholdReached`, `isExceeded`, `eligibleTransactionCount`, `excludedUnconvertedCount`) using single-query batched expense loading, `[monthStart, nextMonthStart)` calendar-month boundaries, `EXPENSE`-only semantics (`STANDARD` + `REFUND` + `ADJUSTMENT`), and strict multi-currency safety.
  - Added comprehensive isolated test suite `tests/backend/budgets.test.js` and updated `docs/API_DOCUMENTATION.md`.
- **Validation:** Complete backend test suite passed (`43 / 43` tests across `auth`, `categories`, `transactions`, `budgets`, `0` failures, `0` leftover DB rows); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed.

### Entry 15 — Phase 3 Step 5: Recurring Expenses API
- **Date:** 2026-12-05
- **Summary:**
  - Implemented Recurring Expenses API (`src/backend/src/validators/recurringExpense.validator.js`, `src/backend/src/services/recurringExpense.service.js`, `src/backend/src/controllers/recurringExpense.controller.js`, `src/backend/src/routes/recurringExpense.routes.js`, mounted at `/api/recurring-expenses` in `routes/index.js`).
  - Supported all four frequencies (`DAILY`, `WEEKLY`, `MONTHLY`, `YEARLY`), positive `Prisma.Decimal` amounts, supported currencies, real calendar dates with full resulting-state validation on `PATCH` (`endDate >= startDate`, `nextDueDate >= startDate`), owned unarchived `EXPENSE` categories, `isActive` toggling/filtering, and safe deletion (deactivate via `isActive = false` when linked transactions exist without touching transactions; physical delete when unused; `P2003`/`P2025` concurrency fallbacks).
  - Added isolated automated test suite `tests/backend/recurring-expenses.test.js` and updated `docs/API_DOCUMENTATION.md`.
- **Validation:** Complete backend test suite passed (`48 / 48` tests across all 5 suites, `0` failures, `0` leftover DB rows); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed cleanly.

### Entry 16 — Phase 3 Step 5 Integration Review (Transactions <-> Recurring Expenses)
- **Date:** 2026-12-05
- **Summary:**
  - Updated `src/backend/src/services/transaction.service.js` to reject linking a new transaction (or changing an existing transaction's `recurringExpenseId`) to an inactive recurring expense (`400 Bad Request`), while preserving full read/update access on historical transactions already linked prior to deactivation.
  - Tightened the `P2003` fallback in `src/backend/src/services/recurringExpense.service.js` so deactivation occurs only on the expected `transactions_recurring_expense_id` foreign-key conflict (verified by constraint metadata or linked transaction count), never swallowing unrelated FK errors.
  - Added integration & concurrent link/delete race tests in `tests/backend/recurring-expenses.test.js` and updated `docs/API_DOCUMENTATION.md`.
- **Validation:** Complete backend test suite passed (`49 / 49` tests, `0` failures, `0` leftover DB rows); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed.

### Entry 17 — Phase 3 Step 6: Reports & Analytics API
- **Date:** 2026-12-05
- **Summary:**
  - Implemented Reports & Analytics API (`src/backend/src/validators/report.validator.js`, `src/backend/src/services/report.service.js`, `src/backend/src/controllers/report.controller.js`, `src/backend/src/routes/report.routes.js`, mounted at `/api/reports` in `routes/index.js`): `GET /api/reports/summary`, `GET /api/reports/by-category`, and `GET /api/reports/monthly-trend`.
  - Enforced strict authentication (`requireAuth`), strict `req.user.id` scoping across all parameterized `prisma.$queryRaw` queries, strict Zod query validation (`.strict()`, rejecting unknown params, `userId`, invalid/half/inverted dates, mixing `year` with `startDate`/`endDate`, and custom monthly-trend ranges over 24 calendar months).
  - Implemented exact PostgreSQL `NUMERIC` + `Prisma.Decimal` calculations (zero JS floats), Budget-consistent multi-currency rules with per-currency `excludedByCurrency` breakdowns, `STANDARD`/`REFUND`/`ADJUSTMENT` signed semantics, archived & `"Uncategorized"` category buckets (`percentageOfTotal: null` when overall or category net total `<= 0`), and zero-filled monthly trend buckets.
  - Added isolated automated test suite `tests/backend/reports.test.js` (5 tests covering auth, strict validation, defaults/empty periods, full Q1 2026 calculation + cross-endpoint reconciliation + user isolation, and multi-currency + year-end calendar rollover) and updated `docs/API_DOCUMENTATION.md`.
- **Validation:** Complete backend test suite passed (`54 / 54` tests across all 6 suites, `0` failures, `0` leftover DB rows); `prisma validate`, `prisma migrate status`, and JS syntax checks all passed cleanly.

### Entry 18 — Phase 3 Step 6 Final Focused Audit (Reports & Analytics API)
- **Date:** 2026-12-05
- **Summary:**
  - Completed focused audit across `report.service.js`, `report.validator.js`, `report.controller.js`, `report.routes.js`, `reports.test.js`, `budget.service.js`, `transaction.service.js`, and Prisma schema/constraints covering archived categories, negative category/overall totals, `Prisma.Decimal` math, partial-month trends, currency exclusions, cross-endpoint reconciliation, and UTC date defaults/validation.
  - Zero production defects found; no production source, schema, migration, or dependency files were modified.
  - Added one focused audit edge-case verification test in `tests/backend/reports.test.js` explicitly asserting negative income & non-positive overall category denominators (`percentageOfTotal: null` even for positive categories when overall total `<= 0`), partial first/last multi-month custom ranges (`2026-01-10..2026-03-16`) with excluded counts and `/summary` reconciliation, `/by-category` UTC default month, and the 25-calendar-month bucket cap (`2024-01-31..2026-01-01` -> `400`).
- **Validation:** Complete backend test suite passed (`55 / 55` tests across all 6 suites, `0` failures, `0` leftover DB rows); `prisma validate`, `prisma migrate status`, JS syntax check (`44` files, `0` failures, `0` `$queryRawUnsafe` matches), and DB cleanup check all passed cleanly.

### Entry 19 — Phase 4 Step 1: Frontend Foundation
- **Date:** 2026-12-05
- **Summary:**
  - Initialized `src/frontend/` with React 19 (`19.3.1`), React DOM (`19.3.1`), React Router (`7.18.7`), Vite (`6.4.6`), `@vitejs/plugin-react` (`4.7.0`), Tailwind CSS v4 (`4.3.5`), and `@tailwindcss/vite` (`4.3.5`) strictly inside `src/frontend/` (zero backend dependency or lockfile changes). Added `frontend:dev`, `frontend:build`, and `frontend:preview` root scripts in `package.json`.
  - Configured `src/frontend/vite.config.js` pinned to `http://localhost:5173` (`strictPort: true`), `src/frontend/.env.example`, `src/frontend/index.html`, `src/frontend/src/config/env.js`, and `src/frontend/src/styles/index.css`.
  - Implemented centralized native `fetch` API client (`src/frontend/src/services/apiClient.js`) with `credentials: 'include'`, backend response envelope parsing, normalized `ApiError`, in-memory CSRF token caching with concurrent request deduplication, and single-retry refresh strictly on explicit CSRF `403` errors (never retrying unrelated `403`s; zero `localStorage`/`sessionStorage` usage).
  - Implemented `authService.js`, `AuthContext.jsx` (bootstrapped via `GET /api/auth/me`, safe under React 19 `StrictMode` & unmount), `useAuth.js`, `ProtectedRoute.jsx`, `PublicOnlyRoute.jsx`, responsive `AuthLayout.jsx` & `AppLayout.jsx`, working `LoginPage.jsx` & `RegisterPage.jsx` (exact backend Zod fields + 9 currencies), 6 protected placeholder pages (`Dashboard`, `Transactions`, `Categories`, `Budgets`, `Recurring`, `Reports`), and `NotFoundPage.jsx`.
  - Updated `README.md` with frontend installation/run steps and the `http://localhost:5173` origin requirement.
- **Validation:** `npm run frontend:build` passed (`63 modules transformed`, `0` errors); live integration verification against `localhost:5173` and `localhost:5000` passed (CSRF deduplication, registration + `HttpOnly` cookie, session restoration, single CSRF 403 retry, non-CSRF 403 non-retry, logout & re-login); zero browser storage or `document.cookie` usage in `src/frontend/src/`; backend regression passed (`55 / 55` tests, `0` leftover DB rows); `prisma validate` and `prisma migrate status` passed with zero backend file changes.

### Entry 20 — Phase 4 Step 1 Final Quality Audit (Frontend Foundation)
- **Date:** 2026-12-05
- **Summary:**
  - Completed focused audit across frontend API client, AuthContext, route guards, forms, layouts, Vite/Tailwind v4 config, security scan, and README run instructions.
  - Fixed 3 genuine defects identified during audit:
    1. `src/frontend/src/services/apiClient.js`: deduplicated concurrent `forceRefresh` CSRF token requests via `if (inFlightCsrfPromise) return inFlightCsrfPromise;` (and added explicit `.js` relative import extensions in `apiClient.js`/`authService.js` + `import.meta.env?.VITE_API_BASE_URL` in `env.js`).
    2. `src/frontend/src/context/AuthContext.jsx`: fixed `logout()` so `setUser(null)` runs only on server-confirmed logout or `401` (expired session), preventing network/5xx errors from clearing client state and hiding the error alert while an `HttpOnly` cookie remains active.
    3. `src/frontend/src/pages/LoginPage.jsx`, `RegisterPage.jsx`, and `src/frontend/src/layouts/AppLayout.jsx`: added synchronous `useRef`-backed submission locks (`isSubmittingRef`, released in `finally`) on `LoginPage` and `RegisterPage` (preventing same-tick duplicate submissions before React state updates), added logout re-entry guard in `AppLayout`, and passed unmapped backend Zod errors to `ErrorBanner`.
  - Added focused zero-dependency frontend unit suite `tests/frontend/apiClient.test.mjs` (`5 / 5` tests passing).
- **Validation:** `node --test tests/frontend/apiClient.test.mjs` (`5 / 5`), `npm run frontend:build` (`63 modules transformed`, `1.16s`), `npm run test:backend` (`55 / 55`), `prisma validate`, `prisma migrate status`, security scan (`0` hits across `27` files), and DB row count (`0` across all 5 tables) all passed cleanly. Real browser automation remained unavailable (Chrome remote debugging inactive).

### Entry 21 — Phase 4 Step 2.1: Frontend Category Service & Unit Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/services/categoryService.js` implementing `listCategories`, `createCategory`, `updateCategory`, `deleteCategory`, and `restoreCategory` strictly on top of the existing `apiClient` (preserving `AbortSignal` forwarding, `credentials: 'include'`, automatic CSRF handling, and `ApiError` responses; zero new dependencies).
  - Enforced strict backend Zod field allowlists (`{ name, type, color, icon }` on create; `{ name, color, icon }` on update — never sending `type` or `userId`), trimmed strings, normalized empty optional `color`/`icon` values to `null`, and preserved explicit `null` values.
  - Created dependency-free unit test suite `tests/frontend/categoryService.test.mjs` (5 tests).
- **Validation:** `node --test tests/frontend/apiClient.test.mjs tests/frontend/categoryService.test.mjs` (`10 / 10` passed: 5 API client + 5 category service); `npm run frontend:build` passed (`1.16s`); `prisma validate` and `prisma migrate status` confirmed zero backend/schema changes.

### Entry 22 — Phase 4 Step 2.2: Category Form Modal & Confirmation Dialog
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/components/ConfirmDialog.jsx` — reusable accessible confirmation dialog (`role="dialog"`, `aria-modal="true"`, `default`/`destructive` variants, Escape-to-cancel, Tab focus trap, focus restoration, body scroll lock, processing disabled states, inline `ErrorBanner` support).
  - Created `src/frontend/src/components/CategoryFormModal.jsx` — create/edit category modal wired exclusively to `categoryService.js` (`createCategory`/`updateCategory`), with read-only `type` in edit mode (never sent on `PATCH`), curated hex color presets + custom hex preservation, empty-to-`null` normalization, synchronous `useRef` submission lock released in `finally`, preserved form values on error, inline field + `ErrorBanner` errors, and full dialog accessibility.
  - Created zero-dependency component compile & render tests in `tests/frontend/categoryComponents.test.mjs` (3 tests). `CategoriesPage.jsx` remains untouched for Step 2.3.
- **Validation:** `node --test tests/frontend/*.test.mjs` (`13 / 13` passed across 3 suites); `npm run frontend:build` passed cleanly; zero backend, schema, migration, or dependency changes.

### Entry 23 — Phase 4 Step 2.3: Categories Management Page (`CategoriesPage.jsx`)
- **Date:** 2026-12-05
- **Summary:**
  - Implemented `src/frontend/src/pages/CategoriesPage.jsx` replacing the Step 1 placeholder and integrating `categoryService.js`, `CategoryFormModal.jsx`, `ConfirmDialog.jsx`, `ErrorBanner.jsx`, and `LoadingSpinner.jsx`.
  - Supported responsive category card listing with validated hex color swatches (`getSafeCategoryColor`), `EXPENSE`/`INCOME` and `Archived` badges, `All`/`Expense`/`Income` + `Show archived` filters, `AbortController` + monotonic `requestIdRef` stale-request protection, create/edit modals, destructive delete/archive confirmation distinguishing `"deleted"` vs `"archived"` backend actions, one-click restore with synchronous `useRef` locks (`isDeletingRef`, `restoringIdsRef`), and distinct empty vs. filtered no-results states.
  - Added 4 dependency-free tests in `tests/frontend/categoriesPage.test.mjs` and verified 9-step live integration against real Express + PostgreSQL with full synthetic cleanup.
- **Validation:** `node --test tests/frontend/*.test.mjs` (`17 / 17` passed); `npm run frontend:build` (`66 modules transformed`, `1.03s`); `npm run test:backend` (`55 / 55` passed); `prisma validate`, `prisma migrate status`, and clean DB counts (`0` rows across all 5 tables) all passed.

### Entry 24 — Phase 4 Step 2.4: Categories Management Documentation & Final Verification
- **Date:** 2026-12-05
- **Summary:**
  - Updated genuinely outdated documentation without altering approved Categories implementation code:
    - `docs/USER_GUIDE.md`: documented user-created categories (no auto-seeded built-in categories), `INR` default currency, create/edit/filter/delete-vs-archive/restore workflows, and accurate implemented vs. planned UI status.
    - `docs/API_DOCUMENTATION.md`: clarified Category response payloads and corrected Section 4 `200 OK` update method from `PUT` to `PATCH`.
    - `docs/ARCHITECTURE.md`, `docs/README.md`, and root `README.md`: updated phase status banners to Phase 4 Step 2 without claiming unfinished frontend UI screens are complete.
  - Completed Part 2 implementation review across `categoryService.js`, `CategoryFormModal.jsx`, `ConfirmDialog.jsx`, and `CategoriesPage.jsx` — zero defects found, zero code changes needed.
- **Validation:** `node --test tests/frontend/*.test.mjs` (`17 / 17` passed across 4 suites); `npm run frontend:build` (`66 modules transformed`, `1.11s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `prisma validate` and `npx prisma migrate status` (`2 migrations`, up to date); security scan (`0` hits across `30` frontend files); clean DB (`0` rows across all 5 tables). Automated real-browser verification remains pending (Chrome remote debugging inactive).

### Entry 25 — Phase 4 Step 3.1: Frontend Transaction Service & Unit Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/services/transactionService.js` implementing `listTransactions`, `createTransaction`, `updateTransaction`, `deleteTransaction`, and the pure-string `toNegativeRefundAmountString` helper exclusively on top of `apiClient` (zero new dependencies, zero backend changes).
  - Enforced strict query and payload allowlists (never sending `userId` or unsupported params), preserved `PATCH` omission semantics vs. explicit `null` clearing, preserved exact decimal strings without float conversion, forwarded `AbortSignal`, and propagated backend `ApiError` (`400`/`409`).
  - Created dependency-free unit test suite `tests/frontend/transactionService.test.mjs` (5 tests). `TransactionsPage.jsx` remains untouched for Step 3.3.
- **Validation:** `node --test tests/frontend/*.test.mjs` (`22 / 22` passed across 5 suites, including `5 / 5` new transaction service tests); `npm run frontend:build` (`66 modules transformed`, `1.04s`); `npm run test:backend` (`55 / 55` passed); `prisma validate`, `prisma migrate status`, and DB row counts (`0` across all 5 tables) all passed cleanly.

### Entry 26 — Phase 4 Step 3.2: Transaction Form Modal, Refund Modal & Component Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/components/TransactionFormModal.jsx` supporting Create (`STANDARD`/`ADJUSTMENT`) and Edit (including safe editing of existing `REFUND` transactions with preserved `type`, `kind`, and `parentTransactionId`), browser-local `YYYY-MM-DD` date defaults (`getLocalTodayDateString` without `toISOString`), type-filtered active categories with single-archived-category preservation in edit mode, cross-currency optional FX fields without client-side `convertedAmount` calculation, strict PATCH omission vs. explicit `null` preservation (including preserving `recurringExpenseId` and FX values on unrelated edits, and clearing both FX rate & date on deliberate clear or switch to same-currency), synchronous `useRef` submit lock, and accessible dialog semantics.
  - Created `src/frontend/src/components/RefundModal.jsx` for recording refunds on `STANDARD EXPENSE` transactions using `toNegativeRefundAmountString`, preserving parent `originalCurrency`/`baseCurrency`, carrying over explicit parent `exchangeRate` and `exchangeRateDate` on cross-currency parents so the backend computes negative `convertedAmount` in `Prisma.Decimal` (never calculating `convertedAmount` or inventing rates in the frontend, and displaying an explicit unconverted limitation notice when a cross-currency parent has no stored FX rate), applying parent category only when active & `EXPENSE` (else `null`), and displaying backend refund-limit errors while retaining form inputs.
  - Created 7 zero-dependency component & payload tests in `tests/frontend/transactionComponents.test.mjs` and added cross-layer integration test `tests/integration/refund-fx.test.mjs` proving same-currency, cross-currency with FX, cross-currency without FX (same `originalCurrency` validated directly by `assertRefundTotalsWithinParent` in `originalCurrency`), incompatible currency rejection (`400`), and exact Budgets/Reports reconciliation. `TransactionsPage.jsx` remains untouched for Step 3.3.
- **Validation:** `node --test tests/frontend/*.test.mjs` (`29 / 29` passed across 6 suites); `node --test tests/integration/refund-fx.test.mjs` (`1 / 1` passed); `npm run frontend:build` (`66 modules transformed`, `1.14s`); `npm run test:backend` (`55 / 55` passed); `prisma validate`, `prisma migrate status`, and DB row counts (`0` across all 5 tables) all passed cleanly.

### Entry 27 — Phase 4 Step 3.3: Transactions Management Page (`TransactionsPage.jsx`)
- **Date:** 2026-12-05
- **Summary:**
  - Implemented `src/frontend/src/pages/TransactionsPage.jsx` replacing the Step 1 placeholder and integrating `transactionService.js`, `categoryService.js`, `TransactionFormModal.jsx`, `RefundModal.jsx`, `ConfirmDialog.jsx`, `ErrorBanner.jsx`, and `LoadingSpinner.jsx`.
  - Added responsive transaction card list displaying timezone-safe calendar dates (`formatCalendarDate`), exact string monetary amounts (`formatDisplayAmount`), cross-currency converted amounts or unconverted badges, distinct `INCOME`/`EXPENSE` and `REFUND`/`ADJUSTMENT` badges, safe hex category color dots, and graceful handling of missing descriptions, uncategorized items, and archived categories.
  - Implemented backend-supported filters (`All`/`Expense`/`Income`, `All kinds`/`Standard`/`Refund`/`Adjustment`, Category dropdown including archived categories, `From`/`To` calendar dates with inverted-range guard, `Newest`/`Oldest` sort, `Reset filters`), pagination (`Previous`/`Next`, `10`/`20`/`50` per page, reset to page 1 on filter change and after successful transaction creation via `getNextPageAfterFormSuccess` while preserving active filters/sort, step-back to `page - 1` when deleting the last item on `page > 1`), `AbortController` + monotonic `requestIdRef` stale-request protection, preserved list data on refresh failures, and synchronous `isDeletingRef` mutation lock.
  - Added 6 zero-dependency tests in `tests/frontend/transactionsPage.test.mjs` and verified 8-step live end-to-end Transactions flow against real Express + PostgreSQL with full synthetic cleanup.
- **Validation:** `node --test tests/frontend/*.test.mjs` (`35 / 35` passed across 7 suites); `node --test tests/integration/refund-fx.test.mjs` (`1 / 1` passed); `npm run frontend:build` (`69 modules transformed`); `npm run test:backend` (`55 / 55` passed); security scan (`0` hits across `33` frontend files); `prisma validate`, `prisma migrate status`, and DB row counts (`0` across all 5 tables) all passed cleanly. Manual real-browser verification remains pending.

### Entry 28 — Phase 4 Step 3.4: Transactions Management Documentation & Final Verification
- **Date:** 2026-12-05
- **Summary:**
  - Updated project documentation to accurately reflect the completed Transactions Management UI without modifying any frontend/backend application source code, Prisma schema, migrations, or dependencies:
    - `docs/USER_GUIDE.md`: documented `/transactions` listing, displayed fields, supported filters/sorting (without advertising unsupported text search or uncategorized-only filter), pagination (`10`/`20`/`50`, reset to page 1 on filter change and after creation while keeping active filters/sort, last-item delete step-back), create/edit/refund/delete workflows, exact decimal-string handling, archived-category behavior, cross-currency FX and refund rules, and loading/empty/retry/error states.
    - `docs/API_DOCUMENTATION.md`: clarified Section 3.4 `GET`/`POST`/`GET :id`/`PATCH`/`DELETE` envelopes, `pagination` fields, `PATCH` omission vs. explicit `null` semantics, and exact backend refund currency rules (same `originalCurrency` validated directly in `originalCurrency`; differing `originalCurrency` requiring compatible `convertedAmount` in a shared `baseCurrency`).
    - `docs/ARCHITECTURE.md`, `docs/README.md`, and root `README.md`: updated phase status accurately to Phase 4 Step 3 (keeping Budgets, Recurring Expenses, and Reports/Charts UI marked as planned and noting pending manual browser visual verification).
- **Validation:** `node --test tests/frontend/*.test.mjs` (`35 / 35` passed across 7 suites); `npm run frontend:build` (`69 modules transformed`, `1.17s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `node --test tests/integration/refund-fx.test.mjs` (`1 / 1` passed); `prisma validate` and `npx prisma migrate status` (`2 migrations`, up to date); security & direct-fetch scan (`0` hits across `33` frontend files); DB row counts (`0` across all 5 tables). Manual visual browser verification remains pending.

### Entry 29 — Phase 4 Step 4.2: Frontend Budget Service & Unit Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/services/budgetService.js` implementing `listBudgets(filters, options)`, `createBudget(payload, options)`, `updateBudget(id, payload, options)`, and `deleteBudget(id, options)` exclusively through `apiClient.js`.
  - Enforced strict query allowlisting (`month`, `year`, `categoryId`, `scope` in `overall`/`category`) and strict POST/PATCH body allowlisting (`month`, `year`, `limitAmount`, `categoryId`, `currency`, `alertThresholdPercent`), ensuring `userId` and unknown parameters are never sent, `limitAmount` remains an exact trimmed decimal string without JavaScript float math, integer fields (`month`, `year`, `alertThresholdPercent`) are sent as JSON integers without silently truncating invalid values, `PATCH` preserves omitted (`undefined`) fields vs. explicit `categoryId: null` (overall budget), `AbortSignal` options are forwarded, and backend `ApiError` details (including `409` duplicate budget conflicts) propagate intact.
  - Created 4 dependency-free unit tests in `tests/frontend/budgetService.test.mjs` covering GET query serialization and `AbortSignal` forwarding, POST payload normalization and allowlisting, PATCH omission vs. explicit `null` semantics, DELETE URL construction, and error propagation. `BudgetsPage.jsx`, backend source, Prisma schema, migrations, and dependencies remain untouched.
- **Validation:** `node --test tests/frontend/budgetService.test.mjs` (`4 / 4` passed); `node --test tests/frontend/*.test.mjs` (`39 / 39` passed across 8 suites); `npm run frontend:build` (`69 modules transformed`, `1.64s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date); DB row counts (`0` across all 5 tables).

### Entry 30 — Phase 4 Step 4.3: Budget Form Modal (`BudgetFormModal.jsx`) & Component Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/components/BudgetFormModal.jsx` supporting create and edit modes for monthly budgets using `budgetService.js` exclusively (zero direct `fetch` or `categoryService` calls).
  - Implemented all budget fields (`month` 1–12, `year` 2000–2100, exact positive decimal-string `limitAmount` without JavaScript float math, `currency`, `scope` Category vs. Overall, `categoryId` for expense categories, and `alertThresholdPercent` 1–100) with create-mode defaults from parent-selected month/year, authenticated user `baseCurrency`, and threshold `80`, and edit-mode population strictly from summary-independent budget properties.
  - Preserved archived categories when editing existing budgets via `budget.category` while excluding `INCOME` categories and preventing archived categories from being offered as new assignments.
  - Enforced strict PATCH omission semantics (sending only changed fields, sending explicit `categoryId: null` when switching from category scope to overall scope, and preserving `categoryId: null` on overall budget edits), strict integer payload fields without silently rounding/truncating invalid inputs, synchronous `useRef` duplicate-submission lock (`isSubmittingRef`), disabled controls during submission, preserved form state + `ErrorBanner` / field-error display on API failure, unmount-safe cleanup (`isMountedRef`), Escape/backdrop/Cancel guards, accessible dialog markup, Tab focus trap, and body-scroll locking.
  - Created 7 zero-dependency unit and static-render tests in `tests/frontend/budgetComponents.test.mjs` covering create/edit initialization, archived-category preservation, POST/PATCH payload rules, required/range validation without truncation, create/edit/no-change callbacks, API failure preservation, duplicate-submission prevention, unmount safety, cancellation guards, and accessible rendering. `BudgetsPage.jsx`, backend files, Prisma schema, migrations, dependencies, and unrelated docs remain untouched.
- **Validation:** `node --test tests/frontend/budgetComponents.test.mjs` (`7 / 7` passed); `node --test tests/frontend/*.test.mjs` (`46 / 46` passed across 9 suites); `npm run frontend:build` (`69 modules transformed`, `1.08s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date). Limitations: Node tests use mocked `fetch` and `renderToStaticMarkup` / submission-controller unit tests rather than a live browser DOM, so real browser keyboard focus movement, focus trap cycling, scroll locking, and live Budgets page integration remain pending until Step 4.4 and manual browser verification.

### Entry 31 — Phase 4 Step 4.4: Budget Management Page (`BudgetsPage.jsx`) & Integration Verification
- **Date:** 2026-12-05
- **Summary:**
  - Replaced the placeholder in `src/frontend/src/pages/BudgetsPage.jsx` with the full monthly Budgets Management UI powered by `budgetService.js`, `categoryService.js` (`type: 'EXPENSE', includeArchived: false`), `BudgetFormModal.jsx`, `ConfirmDialog.jsx`, `ErrorBanner.jsx`, and `LoadingSpinner.jsx`.
  - Implemented local-calendar month/year initialization (`getInitialLocalPeriod`, never using UTC `toISOString`), Previous/Next month navigation with safe year rollover and boundary disabling at January 2000 / December 2100, direct Month & Year (`2000–2100`) selectors, a `"Current month"` quick-jump button, and All/Overall/Category scope filtering (monthly budgets only; no annual budgets).
  - Rendered grouped responsive Overall Monthly Budget and Category Budgets cards (`BudgetCard` / `BudgetsContent`) displaying backend `summary` values directly (`limitAmount`, `spentAmount`, `remainingAmount`, `percentageUsed`, `alertThresholdPercent`, `isAlertThresholdReached`, `isExceeded`, `eligibleTransactionCount`, `excludedUnconvertedCount`), enforcing strict status priority (`Exceeded` -> `Alert threshold reached` -> `On track`), clamping progress-bar width to `0–100%` without modifying displayed backend percentages (including `>100%` and negative values), formatting exact monetary strings with zero JS float arithmetic, displaying excluded-unconverted foreign-currency notices, preserving archived-category badges, and handling missing/nullable category or summary fields safely.
  - Integrated `BudgetFormModal` (create defaults to selected month/year, navigates to newly created budget's month/year and preserves non-conflicting filters, passes active `EXPENSE` categories only so archived categories are never offered for new assignments while preserved in edit mode) and `ConfirmDialog` (synchronous `isDeletingRef` lock, backend error display, safe handling of `{ budget }` DELETE responses without assuming `category`/`summary`, and post-delete refresh).
  - Implemented initial loading, subtle `"Updating..."` refresh indicator, initial error + Retry, refresh error preserving already-loaded cards + Retry, distinct empty states (empty month with Create CTA vs. empty filtered scope with `"Show all scopes"` CTA), and `AbortController` + monotonic `requestIdRef` stale-response protection.
  - Created 8 zero-dependency tests in `tests/frontend/budgetsPage.test.mjs` and executed live frontend-to-backend integration verification against the real Express app and PostgreSQL database covering overall/category creation & listing, `409` duplicate conflicts, limit/threshold edits, switching a category budget to overall (`categoryId: null`), deleting a budget, and rendering real backend summary values & excluded-unconverted notices (full cleanup verified: `0` rows across all 5 tables). Backend source, Prisma schema, migrations, dependencies, and unrelated frontend features remain untouched.
- **Validation:** `node --test tests/frontend/budgetsPage.test.mjs` (`8 / 8` passed); `node --test tests/frontend/*.test.mjs` (`54 / 54` passed across 10 suites); `npm run frontend:build` (`71 modules transformed`, `1.15s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `node --test tests/integration/*.test.mjs` (`1 / 1` passed); live Express + PostgreSQL Budgets integration check (`PASS`, DB row counts `0` across all 5 tables); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date); frontend security scan (`32` files scanned, `0` hits). Limitations: automated frontend tests rely on `renderToStaticMarkup` and direct async controller tests in Node rather than a live browser DOM, so interactive manual visual/browser verification (keyboard focus trap, responsive viewport check, live clicking in Chrome) remains pending.

### Entry 32 — Phase 4 Step 4.5: Budget Management Documentation & Final Verification
- **Date:** 2026-12-05
- **Summary:**
  - Updated project documentation only (zero modifications to frontend/backend source code, Prisma schema, migrations, or dependencies) to accurately document the completed Monthly Budgets Management feature:
    - `docs/USER_GUIDE.md`: updated phase status to Phase 4 Step 4 and expanded Section 2.4 (`Monthly Budgets Management`) covering monthly-only budgets (`January 2000 – December 2100`), local current-month defaults, Prev/Next navigation with year rollovers and boundary disabling, direct Month/Year selectors and `Current month` jump, `All`/`Overall`/`Category` scope filtering, overall & category cards, exact backend-computed Spent/Limit/Remaining values and unmodified `percentageUsed` alongside `0–100%` clamped progress bars, status priority (`Exceeded` -> `Alert threshold reached` -> `On track`), excluded unconverted foreign-currency transaction notices, create/edit/delete workflows (including automatic navigation to a newly created budget's month, `categoryId: null` overall semantics, `409` duplicate prevention, and archived-category preservation without offering archived categories for new assignments), and loading/empty/retry/error UI states.
    - `docs/API_DOCUMENTATION.md`: clarified Section 3.5 (`Budgets — Monthly Budgets Only`) detailing integer `month` (`1–12`), `year` (`2000–2100`), and `alertThresholdPercent` (`1–100`), `PATCH` omission vs. explicit `categoryId: null` and unchanged archived `EXPENSE` category preservation, and `DELETE` returning `{ budget }` without `category` or `summary`.
    - `docs/ARCHITECTURE.md`, `docs/README.md`, and root `README.md`: updated phase status accurately to Phase 4 Step 4 (marking Categories, Transactions, and Monthly Budgets UI complete while keeping Recurring Expenses and Reports/Charts UI marked as planned and noting pending manual browser visual verification).
- **Validation:** `node --test tests/frontend/*.test.mjs` (`54 / 54` passed across 10 suites); `npm run frontend:build` (`71 modules transformed`, `1.63s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `node --test tests/integration/*.test.mjs` (`1 / 1` passed); live Express + PostgreSQL Budgets integration check (`PASS`, `LIVE_BUDGETS_INTEGRATION_OK`); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date); PostgreSQL database row counts (`0` across all 5 tables: `users`, `categories`, `transactions`, `budgets`, `recurringExpenses`); frontend security scan (`32` files scanned, `0` hits). Remaining limitation: manual visual and interactive browser verification in Chrome remains pending.

### Entry 33 — Phase 4 Step 5.2: Frontend Recurring Expense Service & Unit Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/services/recurringExpenseService.js` implementing `listRecurringExpenses(filters, options)`, `createRecurringExpense(payload, options)`, `updateRecurringExpense(id, payload, options)`, and `deleteRecurringExpense(id, options)` exclusively through `apiClient.js` (zero direct `fetch` calls).
  - Enforced strict query allowlisting (`frequency` in `DAILY|WEEKLY|MONTHLY|YEARLY`, `isActive` serialized as `"true"`/`"false"`, and `categoryId`), strict 10-field POST/PATCH allowlisting (`title`, `description`, `amount`, `currency`, `frequency`, `startDate`, `endDate`, `nextDueDate`, `categoryId`, `isActive`), ensuring `userId` and unknown properties are never sent, `amount` remains an exact trimmed decimal string without JavaScript floating-point math, `PATCH` preserves omission (`undefined`) vs. explicit `null` for nullable fields (`description`, `endDate`, `categoryId`), boolean `isActive` updates are preserved, `AbortSignal` options are forwarded, `DELETE` preserves `{ action, recurringExpense }` for both `"deleted"` and `"deactivated"` outcomes, and backend `ApiError` details propagate intact.
  - Created 4 zero-dependency unit tests in `tests/frontend/recurringExpenseService.test.mjs` covering unfiltered and filtered GET URL serialization, `AbortSignal` forwarding, POST allowlist and exact decimal-string preservation, optional nullable fields, PATCH omission vs. explicit `null` and boolean `isActive` toggling, DELETE `"deleted"` and `"deactivated"` responses, `ApiError` (`400`/`404`) propagation, and direct-`fetch` exclusion. `RecurringPage.jsx`, modal components, backend source, Prisma schema/migrations, dependencies, and existing services remain untouched.
- **Validation:** `node --test tests/frontend/recurringExpenseService.test.mjs` (`4 / 4` passed); `node --test tests/frontend/*.test.mjs` (`58 / 58` passed across 11 suites); `npm run frontend:build` (`71 modules transformed`, `1.26s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date). Limitations: service unit tests mock `globalThis.fetch` via `apiClient`; UI modal, page integration, and live PostgreSQL recurring-expense UI checks are deferred to Steps 5.3 and 5.4.

### Entry 34 — Phase 4 Step 5.3: Recurring Expense Form Modal (`RecurringExpenseFormModal.jsx`) & Component Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/components/RecurringExpenseFormModal.jsx` supporting Create and Edit modes for recurring expenses using `recurringExpenseService.js` exclusively (zero direct `fetch` or `categoryService` calls).
  - Implemented all 10 fields (`title`, exact positive decimal-string `amount` with zero JS float math, `currency` defaulting to authenticated `user.baseCurrency` with `INR` fallback, `frequency` `DAILY|WEEKLY|MONTHLY|YEARLY` defaulting to `MONTHLY`, optional `categoryId`, browser-local calendar `startDate` never using `toISOString()`, optional `nextDueDate`, optional `endDate`, optional `description`, and `isActive` defaulting to `true`).
  - Enforced strict client validation without silent rounding or truncation (trimmed title 1–120 chars, positive decimal amount up to 12 integer digits and 2 decimal places, supported currency/frequency, Gregorian calendar dates, `nextDueDate >= startDate`, `endDate >= startDate`, description ≤ 255 chars), omitted blank `nextDueDate` on create so backend defaults it to `startDate`, normalized blank optional nullable fields consistently with the service, sent only changed fields on `PATCH` with explicit `null` when clearing `description`/`endDate`/`categoryId`, showed `"No changes to save."` without issuing an empty `PATCH`, and preserved an existing item's archived `EXPENSE` category in edit mode (`(Archived)` label + helper note) while never offering archived or `INCOME` categories for new assignments.
  - Followed established modal conventions: accessible dialog semantics, Escape/Cancel/backdrop guards, Tab focus trap and focus restoration wiring, body-scroll locking, synchronous `useRef` submit lock (`isSubmittingRef`), disabled controls during submission, preserved form state + `ErrorBanner` and mapped field errors on API failure, and unmount safety (`isMountedRef`).
  - Created 7 zero-dependency tests in `tests/frontend/recurringExpenseComponents.test.mjs` covering create defaults, edit population, exact amount preservation, Gregorian date & ordering validation, archived category preservation & `INCOME` exclusion, POST/PATCH payload construction, no-change edit handling, create/edit callbacks, API failure preservation, duplicate-submit lock, unmount safety, cancellation guards, accessible SSR markup, and static security checks. `RecurringPage.jsx`, backend files, Prisma schema/migrations, dependencies, and existing features remain untouched.
- **Validation:** `node --test tests/frontend/recurringExpenseComponents.test.mjs` (`7 / 7` passed); `node --test tests/frontend/*.test.mjs` (`65 / 65` passed across 12 suites); `npm run frontend:build` (`71 modules transformed`, `1.53s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date). Limitations: Node tests verify SSR dialog markup, static handler/security invariants, and mocked-`fetch` submission lifecycles; live browser keyboard focus trapping, focus restoration, body-scroll locking, and `RecurringPage.jsx` integration remain pending until Step 5.4 and manual browser verification.

### Entry 35 — Phase 4 Step 5.4: Recurring Expenses Management Page (`RecurringPage.jsx`) & Live Integration Tests
- **Date:** 2026-12-05
- **Summary:**
  - Replaced the placeholder in `src/frontend/src/pages/RecurringPage.jsx` (preserving route `/recurring`) with the full Recurring Expenses Management UI powered by `recurringExpenseService.js`, `categoryService.js` (`type: 'EXPENSE', includeArchived: false`), `RecurringExpenseFormModal.jsx`, `ConfirmDialog.jsx`, `ErrorBanner.jsx`, and `LoadingSpinner.jsx`.
  - Implemented header (`Recurring Expenses` + `+ Add Recurring Expense`), status filters (`All` / `Active` / `Inactive`), frequency filter (`All frequencies` / `Daily` / `Weekly` / `Monthly` / `Yearly`), and conditional `Reset filters` (without unsupported pagination, search, automatic transaction generation, or reminders).
  - Rendered responsive recurring expense cards (`RecurringExpenseCard` / `RecurringExpensesContent`) displaying title, optional description, `Active` / `Inactive` badge, frequency label, exact decimal-string amount and currency (zero JS float math), category badge with validated hex color dot and `Archived` indicator (or `Uncategorized`), and timezone-safe calendar dates (`Start date`, `Next due`, `End date` or `No end date`).
  - Wired Edit (`RecurringExpenseFormModal`), Activate / Deactivate (`updateRecurringExpense` with synchronous per-item `togglingIdsRef` lock), and Delete (`ConfirmDialog` with synchronous `isDeletingRef` lock explaining the linked-transaction deactivation policy and faithfully reporting authoritative `deleted` vs. `deactivated` backend outcomes without ever claiming permanent deletion when deactivated), preserving active filters after create/edit/toggle/delete.
  - Implemented initial loading, subtle `"Updating..."` refresh indicator, initial error + Retry, refresh error preserving loaded cards + Retry, distinct first-use vs. filtered empty states, and `AbortController` + monotonic `requestIdRef` stale-response protection.
  - Created 7 zero-dependency unit and rendering tests in `tests/frontend/recurringPage.test.mjs` and a focused live Express + PostgreSQL integration test in `tests/integration/recurring-expenses-ui.test.mjs` verifying create, list/filter, edit, activate/deactivate, unused delete (`action: "deleted"`), linked delete (`action: "deactivated"` with linked transaction preserved intact), and clean synthetic-data teardown (`0` synthetic `@example.test` users and `0` synthetic financial rows remaining; existing non-test user untouched). Backend code, Prisma schema, migrations, dependencies, and unrelated features remain untouched.
- **Validation:** `node --test tests/frontend/recurringPage.test.mjs` (`7 / 7` passed); `node --test tests/frontend/*.test.mjs` (`72 / 72` passed across 13 suites); `npm run frontend:build` (`73 modules transformed`, `1.13s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `node --test tests/integration/*.test.mjs` (`2 / 2` passed — `refund-fx.test.mjs` + `recurring-expenses-ui.test.mjs`); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date); frontend security scan (`34` files scanned, `0` hits); synthetic test DB cleanup verified (`0` `@example.test` users, `0` rows across categories/transactions/budgets/recurringExpenses). Limitations: Node page tests use `renderToStaticMarkup` and direct async controller tests rather than a live browser DOM; manual visual and interactive browser verification in Chrome remains pending.

### Entry 36 — Phase 4 Step 5.5: Recurring Expenses Documentation & Final Verification
- **Date:** 2026-12-05
- **Summary:**
  - Updated project documentation only (zero modifications to frontend/backend source code, Prisma schema, migrations, dependencies, or `.env`) to accurately document the completed Recurring Expenses Management feature:
    - `docs/USER_GUIDE.md`: updated phase banner to Phase 4 Step 5; expanded Section 2.5 (`Recurring Expenses Management`) covering `/recurring` navigation, card fields, `DAILY`/`WEEKLY`/`MONTHLY`/`YEARLY` frequencies, active/inactive status and direct toggling, category assignment & archived-category preservation, browser-local `startDate`, optional blank `nextDueDate` defaulting to `startDate`, optional `endDate`, currency and exact decimal-string amounts, status & frequency filters with `Reset filters`, delete vs. deactivate history-preservation rules (unused records physically deleted; linked records deactivated with linked transactions preserved), UI states, and explicit scope limitations (no automatic transaction generation, automatic payments, reminders, notifications, bank integration, or unsupported search/pagination); added Section 4 (`Manual Browser Verification Checklist — Recurring Expenses (Pending)`).
    - `docs/API_DOCUMENTATION.md`: clarified Section 3.6 (`Recurring Expenses`) query allowlist (`frequency`, `isActive`, `categoryId`; no pagination/search/sort), ordering (`isActive DESC`, `nextDueDate ASC`, `title ASC`), `POST`/`PATCH` field & `null` semantics (including unchanged archived `EXPENSE` category preservation and `{ isActive }` toggling), `DELETE` `{ action: "deleted" | "deactivated", recurringExpense }` envelopes, and scope note.
    - `docs/ARCHITECTURE.md`, `docs/README.md`, and root `README.md`: updated phase status accurately to Phase 4 Step 5 (marking Categories, Transactions, Monthly Budgets, and Recurring Expenses UIs complete while keeping Reports/Charts and Dashboard UI screens marked as planned and noting pending manual browser visual verification).
- **Validation:** `node --test tests/frontend/*.test.mjs` (`72 / 72` passed across 13 suites); `npm run test:backend` (`55 / 55` passed across 6 suites); `node --test tests/integration/*.test.mjs` (`2 / 2` passed: `refund-fx.test.mjs` + `recurring-expenses-ui.test.mjs`); `npm run frontend:build` (`73 modules transformed`, `1.02s`); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date); PostgreSQL DB check (`totalUsers: 1` existing user preserved, `syntheticTestUsers: 0`, `categories: 0`, `transactions: 0`, `budgets: 0`, `recurringExpenses: 0`); frontend security scan (`34` files scanned, `0` hits). Remaining manual checks: the 7-item live browser checklist in `docs/USER_GUIDE.md` Section 4 remains pending in Chrome.

### Entry 37 — Phase 4 Step 6.2: Frontend Reports Service & Unit Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/services/reportService.js` implementing `getSummaryReport(params, options)`, `getByCategoryReport(params, options)`, and `getMonthlyTrendReport(params, options)` exclusively via `apiClient.js` (`GET /api/reports/summary`, `GET /api/reports/by-category`, `GET /api/reports/monthly-trend`; zero direct `fetch` or browser storage usage).
  - Enforced strict per-endpoint query allowlisting (`summary`: `startDate`, `endDate`, `currency`; `by-category`: `startDate`, `endDate`, `currency`, `type` in `EXPENSE|INCOME`; `monthly-trend`: `year`, `startDate`, `endDate`, `currency`), omitted undefined/null/empty optional values without inventing defaults, refused combining `year` with `startDate`/`endDate` in `getMonthlyTrendReport` before issuing a network call, never sent `userId` or unknown parameters, forwarded `AbortSignal`, unwrapped the standard `{ success, message, data }` envelope, and preserved `ApiError` propagation.
  - Created 4 zero-dependency unit tests in `tests/frontend/reportService.test.mjs` covering endpoints and HTTP methods, strict query serialization and allowlisting, omission of empty/undefined values, `monthly-trend` `year` vs. custom-range handling and conflict rejection, `AbortSignal` forwarding, response envelope unwrapping, `400`/`401` `ApiError` propagation, and static zero-`fetch`/zero-storage invariants. `ReportsPage.jsx`, chart components, existing services, backend source, Prisma schema/migrations, and dependencies remain untouched.
- **Validation:** `node --test tests/frontend/reportService.test.mjs` (`4 / 4` passed); `node --test tests/frontend/*.test.mjs` (`76 / 76` passed across 14 suites); `npm run frontend:build` (`73 modules transformed`, `1.02s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date). Limitations: service unit tests mock `globalThis.fetch` via `apiClient`; report visualization components, `ReportsPage.jsx`, and live Express + PostgreSQL reports integration tests are deferred to Steps 6.3 and 6.4.

### Entry 38 — Phase 4 Step 6.3: Reusable Reports Visualization Components (`ReportCharts.jsx`) & Tests
- **Date:** 2026-12-05
- **Summary:**
  - Created `src/frontend/src/components/ReportCharts.jsx` with zero added dependencies (no Recharts) containing four reusable, accessible components and pure formatting/dimension helpers:
    - `ReportSummaryCards`: renders backend-provided Total Income, Total Expenses, Net Cashflow (visually distinguished in red when negative), and Savings Rate (`—` when `null`), alongside transaction counts and missing-data fallbacks.
    - `ExcludedCurrencyNotice`: renders only when excluded unconverted foreign-currency transactions exist, explaining the missing conversion clearly and supporting all three backend shapes (`summary`, `category`, and `monthly-trend`).
    - `CategoryBreakdownPanel`: renders Expense or Income category breakdowns with grand total/count, safe validated hex colors, `Archived` badges, explicit `Uncategorized` bucket, exact backend amounts & percentages (`—` when `null`), proportional horizontal progress bars clamped visually to `0–100%` without modifying displayed percentages, and an empty state.
    - `MonthlyTrendPanel`: renders backend annual totals, a responsive dependency-free 12-month SVG grouped bar chart (`role="img"`, meaningful `aria-label`, `<title>`, selected-month highlighting, negative values clamped safely to `0` bar height without turning them into positive bars), an accessible 12-month breakdown table preserving exact backend strings and negative net cashflow, and an empty state.
  - Enforced all financial accuracy rules: zero client-side financial recalculations or JS floating-point money math; numeric parsing restricted strictly to visual SVG/bar dimensions without modifying underlying backend decimal strings.
  - Created 4 zero-dependency tests in `tests/frontend/reportComponents.test.mjs` verifying summary cards, null savings rate, negative net cashflow styling, all three excluded-currency shapes, category rendering/archived/uncategorized/safe colors/clamped bar widths, 12-month SVG chart & accessibility attributes, selected-month highlighting, exact table strings, negative preservation, empty/missing states, and static security invariants. `ReportsPage.jsx`, backend files, Prisma schema/migrations, and dependencies remain untouched.
- **Validation:** `node --test tests/frontend/reportComponents.test.mjs` (`4 / 4` passed); `node --test tests/frontend/*.test.mjs` (`80 / 80` passed across 15 suites); `npm run frontend:build` (`73 modules transformed`, `1.02s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date). Limitations: Node tests verify SSR HTML/SVG markup and helpers via `renderToStaticMarkup`; `ReportsPage.jsx` wiring, live Express + PostgreSQL reports integration, and manual responsive visual inspection in Chrome remain pending for Steps 6.4 and manual browser verification.

### Entry 39 — Phase 4 Step 6.4: Reports & Analytics Page (`ReportsPage.jsx`) & Live Integration Verification
- **Date:** 2026-12-05
- **Summary:**
  - Replaced the placeholder in `src/frontend/src/pages/ReportsPage.jsx` (preserving route `/reports`) with the full Reports & Analytics page powered exclusively by `reportService.js`, `ReportCharts.jsx`, `useAuth`, `ErrorBanner.jsx`, and `LoadingSpinner.jsx` (zero added dependencies; no Recharts).
  - Implemented browser-local initial month/year selection (`getInitialLocalPeriod`, never calling `toISOString()`), Previous/Next month navigation with year rollover and safe `2000–2100` boundary disabling, `Current month` reset button, direct Month & Year (`2000–2100`) selectors, Currency selector defaulting to authenticated `user.baseCurrency` (`INR` fallback), explicit Gregorian calendar date-range bounds (`getMonthCalendarBounds`, leap-year safe) passed to `/summary` and `/by-category`, and explicit `year` passed to `/monthly-trend`.
  - Wired `ReportSummaryCards` + summary-level `ExcludedCurrencyNotice`, `CategoryBreakdownPanel` with `EXPENSE`/`INCOME` toggle preserving selected month/year/currency, and `MonthlyTrendPanel` highlighting the selected month.
  - Implemented parallel three-endpoint fetching (`executeReportsFetch`) using a shared `AbortController`, monotonic `requestIdRef` stale-response guard, `isMountedRef` unmount protection, StrictMode-safe abort cleanup, initial loading & initial error + Retry, subtle `"Updating..."` refresh indicator, and refresh-error banner + Retry preserving previously loaded reports.
  - Created 4 zero-dependency page tests in `tests/frontend/reportsPage.test.mjs` and a live Express + PostgreSQL integration test in `tests/integration/reports-ui.test.mjs` verifying summary, Expense & Income category breakdowns, archived categories, uncategorized items, refunds & adjustments, unconverted foreign-currency exclusions, 12-month trends (positive & negative monthly net cashflow), exact backend reconciliation, and rendered UI output, with targeted synthetic-data cleanup preserving the existing non-test user account. Backend code, Prisma schema, migrations, dependencies, `.env`, and unrelated features remain untouched.
- **Validation:** `node --test tests/frontend/reportsPage.test.mjs` (`4 / 4` passed); `node --test tests/frontend/*.test.mjs` (`84 / 84` passed across 16 suites); `npm run frontend:build` (`75 modules transformed`, `1.25s`); `npm run test:backend` (`55 / 55` passed across 6 suites); `node --test tests/integration/*.test.mjs` (`3 / 3` passed: `refund-fx.test.mjs`, `recurring-expenses-ui.test.mjs`, `reports-ui.test.mjs`); `npm run prisma:validate` (valid); `npx prisma migrate status` (`2 migrations`, up to date); PostgreSQL DB check (`totalUsers: 1` existing user preserved, `syntheticTestUsers: 0`, `categories: 0`, `transactions: 0`, `budgets: 0`, `recurringExpenses: 0`); frontend security scan (`36` files scanned, `0` hits). Limitations: Node page tests use `renderToStaticMarkup` and direct async fetch controller tests rather than a live browser DOM; manual visual and interactive verification in Chrome (month/year/currency switching, SVG chart scaling across mobile/tablet/desktop viewports, and Expense/Income toggling) remains pending.

### Entry 40 — Phase 4 Step 6.5: Reports & Analytics Documentation & Final Verification
- **Date:** 2026-12-05
- **Summary:**
  - Updated project documentation only (zero modifications to frontend/backend source code, Prisma schema, migrations, dependencies, or `.env`) to accurately document the completed Reports & Analytics feature:
    - `docs/USER_GUIDE.md`: updated phase banner to Phase 4 Step 6; expanded Section 2.6 (`Reports & Analytics`) covering `/reports` navigation, browser-local month/year selection (`2000–2100`, year rollover, `Current month` reset, explicit leap-year-safe calendar bounds without UTC `toISOString()`), supported currency selection defaulting to `user.baseCurrency` (`INR` fallback), Monthly Summary cards (exact backend decimal strings, red negative net cashflow, `—` when `savingsRatePercent` is `null`), `Expenses`/`Income` category breakdown switching (safe hex colors, `Archived` badges, explicit `Uncategorized` bucket, visually clamped `0–100%` bars without altering backend percentages), 12-month dependency-free SVG grouped bar chart (`role="img"`, `aria-label`, `<title>`, selected-month highlighting) + accessible 12-month table preserving negative net cashflow, excluded unconverted foreign-currency notices, parallel loading/empty/error/retry/refresh behavior, and limitations (never invents missing exchange rates; no forecasting, AI, exports, or live bank sync); added pending manual browser verification checklist for Reports & Analytics.
    - `docs/API_DOCUMENTATION.md`: clarified Section 3.7 (`Spending Reports & Analytics — Read-Only`) with exact response shapes (including distinct `excludedByCurrency` structures for `/summary` & `/monthly-trend` vs. `/by-category`), query parameters, browser-local explicit range alignment, exact `Prisma.Decimal` math, and multi-currency non-invention rules.
    - `docs/ARCHITECTURE.md`, `docs/README.md`, and root `README.md`: updated phase status accurately to Phase 4 Step 6 (keeping Dashboard overview UI planned next) and updated chart technology descriptions from uninstalled Recharts to the implemented dependency-free SVG + Tailwind visualizations.
- **Validation:**
  - `node --test tests/frontend/*.test.mjs`: `84 / 84` passed across 16 suites (`0` failures).
  - `npm run frontend:build`: PASS (`vite v6.4.6`, `75 modules transformed`, `1.41s`).
  - `npm run test:backend`: `55 / 55` passed across 6 suites (`0` failures).
  - `node --test tests/integration/*.test.mjs`: `3 / 3` passed (`refund-fx.test.mjs`, `recurring-expenses-ui.test.mjs`, `reports-ui.test.mjs`).
  - `npm run prisma:validate`: PASS (`schema.prisma` is valid).
  - `npx prisma migrate status`: PASS (`2 migrations`, database schema is up to date).
  - Frontend security scan (`src/frontend/src/**/*.{js,jsx}`): `36` files scanned, `0` hits.
  - PostgreSQL DB row-count & cleanup check: `totalUsers: 1` (existing non-test user preserved untouched), `syntheticTestUsers: 0`, `categories: 0`, `transactions: 0`, `budgets: 0`, `recurringExpenses: 0`.
  - Remaining manual checks: live Chrome browser verification of `/reports` (initial defaults, month/year/currency switching, Expenses/Income toggle, selected-month chart/table highlight, and responsive mobile/tablet/desktop viewports) remains pending.

### Entry 41 — Dashboard Foundation Shell Polish & Horizontal Overflow Fix (`/dashboard`)
- **Date:** 2026-12-05
- **Summary:**
  - Polished and completed ONLY the existing Dashboard Foundation Shell at `/dashboard` (explicitly **not** implementing or marking complete the larger full financial Dashboard & Overview feature; zero KPI cards, charts, budget summaries, recent transactions, or invented metrics were added):
    - `src/frontend/src/pages/DashboardPage.jsx`: removed the `PagePlaceholder` import/usage and `"Phase 4 Foundation Shell"` development placeholder copy; preserved the existing welcome heading using authenticated `user.name`, Account card (`user.email` with `truncate` + `title` tooltip), Base Currency card (`user.baseCurrency` with `INR` fallback and readable label from `SUPPORTED_CURRENCIES`), and Session Security card (`HTTP-only Cookie Active` / `"Protected with CSRF verification"`); added a clean `"Getting started"` section with React Router `<Link>` navigation cards to `/transactions`, `/categories`, `/budgets`, `/recurring`, and `/reports`; added `LoadingSpinner` handling for `isLoading` and safe fallbacks for missing/partial user data.
    - Fixed the horizontal overflow visible on `/dashboard` by adding `min-w-0` to the 3-column summary cards and switching their breakpoint from `sm:grid-cols-3` to `grid-cols-1 gap-4 md:grid-cols-3` in `src/frontend/src/pages/DashboardPage.jsx`, and adding `overflow-x-hidden` on the outer shell wrapper, `lg:shrink-0` on the desktop `<aside>`, and `min-w-0` / `w-full` on `<main>` and its inner `max-w-6xl` container in `src/frontend/src/layouts/AppLayout.jsx`.
    - Added 6 focused zero-dependency tests in `tests/frontend/dashboardPage.test.mjs` covering authenticated rendering, placeholder removal, all five React Router navigation links, loading state, missing/partial user fallbacks, currency label resolution, responsive overflow-prevention classes, and static security invariants.
  - Preserved all unrelated frontend pages, backend code, Prisma schema & migrations, dependencies, `.env`, and existing local user data untouched.
- **Validation:**
  - `node --test tests/frontend/dashboardPage.test.mjs`: `6 / 6` passed (`0` failures).
  - `node --test tests/frontend/*.test.mjs`: `90 / 90` passed across 17 suites (`0` failures).
  - `npm run frontend:build`: PASS (`vite v6.4.6`, `74 modules transformed`, `1.26s`).
  - `npm run test:backend`: `55 / 55` passed across 6 suites (`0` failures).
  - `npm run prisma:validate`: PASS (`schema.prisma` is valid).
  - `npx prisma migrate status`: PASS (`2 migrations`, database schema is up to date).
  - Frontend security scan (`src/frontend/src/**/*.{js,jsx}`): `36` files scanned, `0` code hits (`localStorage`, `sessionStorage`, `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `eval`, unauthorized direct `fetch`).
  - Remaining manual checks: live Chrome visual verification at `http://localhost:5173/dashboard` across mobile, tablet, and desktop widths to confirm zero horizontal overflow, clean card alignment, and click-through navigation on all five links (automated Chrome DevTools remote debugging is unavailable on this machine). Note: the larger full financial Dashboard & Overview feature remains unimplemented and is **not** marked complete.
