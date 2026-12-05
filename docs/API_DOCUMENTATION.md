# API Documentation — Smart Expense Tracker Web App

> **Status:** Phase 3 Step 6 — Backend Foundation, Authentication, Categories, Transactions, Budgets, Recurring Expenses & Reports/Analytics APIs Implemented (`GET /api/health`, `/api/auth/*`, `/api/categories/*`, `/api/transactions/*`, `/api/budgets/*`, `/api/recurring-expenses/*`, `/api/reports/*` live)  
> **Base URL (Local Dev):** `http://localhost:5000/api`  
> **Data Format:** `application/json`  
> **Validation:** Strict Zod schemas (`.strict()`) on incoming request payloads

---

## 1. Authentication & CSRF Convention (Implemented)

This API uses **JWT authentication stored exclusively in secure HTTP-only cookies**:

- **Authentication Cookie (`access_token`):** Upon `POST /api/auth/register` or `POST /api/auth/login`, the backend signs an `HS256` JWT (containing only `sub: user.id`) and sets it in the `access_token` cookie:
  - `HttpOnly: true` (inaccessible to JavaScript — mitigates XSS token theft).
  - `SameSite`: configured via `COOKIE_SAME_SITE` (default `lax`; supports `lax`, `strict`, `none`).
  - `Secure`: `true` in production (`NODE_ENV=production`) or when `SameSite=none`.
  - `Path: /` and `Max-Age` matched to `JWT_EXPIRES_IN` (default `7d`).
- **No Browser Web Storage:** Authentication tokens are **never** returned in JSON bodies and must **never** be stored in `localStorage` or `sessionStorage`. `requireAuth` reads the token strictly from the `access_token` cookie.
- **Frontend Requests:** All frontend API calls must send `credentials: "include"` so the browser sends cookies automatically.
- **CSRF Protection (Implemented for all `POST`, `PUT`, `PATCH`, `DELETE` under `/api`):**
  1. Call `GET /api/auth/csrf-token` (with `credentials: "include"`) to receive a `csrf_token` cookie and matching `{ csrfToken }` JSON value.
  2. Include `X-CSRF-Token: <csrfToken>` on every state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`).
  3. Backend verifies the header matches the `csrf_token` cookie using constant-time `crypto.timingSafeEqual` AND verifies that any browser `Origin` header matches `CLIENT_URL`. Missing/mismatched tokens or untrusted origins return `403 Forbidden`.

---

## 2. Standard Response Format

### Success Response
```json
{
  "success": true,
  "message": "Transactions retrieved successfully",
  "data": {}
}
```

### Error Response
```json
{
  "success": false,
  "message": "Validation failed",
  "errors": [
    {
      "field": "amount",
      "message": "Amount must be a positive number"
    }
  ]
}
```

---

## 3. REST Endpoints

### 3.1 Health Check *(Implemented)*
| Method | Endpoint | Auth | CSRF | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/health` | Public | No | Runs a live read-only PostgreSQL connectivity probe and returns `{ status: "ok", database: "connected", timestamp }` (`503` if DB is unreachable). |

### 3.2 Authentication (`/api/auth`) *(Implemented)*
| Method | Endpoint | Auth | CSRF | Description |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/auth/csrf-token` | Public | No | Issues `csrf_token` cookie and returns `{ csrfToken }` for double-submit CSRF validation. |
| `POST` | `/api/auth/register` | Public | Required | Validates `{ name, email, password, baseCurrency? }` with strict Zod schema (password >= 8 chars with letter + number, max 72 chars), hashes password with `bcrypt`, stores user, sets `access_token` `HttpOnly` cookie, and returns `201` with safe `{ user }` (no `passwordHash`). Duplicate emails return `409 Conflict`. |
| `POST` | `/api/auth/login` | Public | Required | Validates `{ email, password }`, verifies `bcrypt` hash, sets `access_token` `HttpOnly` cookie, and returns `200` with safe `{ user }`. Invalid credentials return generic `401` (`"Invalid email or password"`). |
| `POST` | `/api/auth/logout` | Protected | Required | Clears the `access_token` `HttpOnly` cookie and returns `{ loggedOut: true }`. |
| `GET` | `/api/auth/me` | Protected | No | Verifies `access_token` cookie via `requireAuth` and returns the authenticated user's safe profile `{ user }` (strictly scoped by `req.user.id`). |

### 3.3 Categories (`/api/categories`) *(Implemented)*
| Method | Endpoint | Auth | CSRF | Description |
| :--- | :--- | :---: | :---: | :--- |
| `GET` | `/api/categories` | Protected | No | Lists categories owned by `req.user.id`. Optional query params: `?type=INCOME\|EXPENSE` and `?includeArchived=true\|false` (defaults to `false`, excluding archived categories). Returns `200` with `{ categories }`. |
| `POST` | `/api/categories` | Protected | Required | Creates a category (`{ name, type, color?, icon? }`, strict Zod validation; optional `color`/`icon` may be strings or `null`) scoped to `req.user.id`. Rejects duplicate `(name, type)` (case-insensitive) with `409 Conflict` (prompting restore if archived). Returns `201` with `{ category }`. |
| `GET` | `/api/categories/:id` | Protected | No | Fetches a single category by UUID strictly scoped via `(id, req.user.id)`. Returns `200` with `{ category }` or `404` if missing or owned by another user. |
| `PATCH` | `/api/categories/:id` | Protected | Required | Partially updates category `name`, `color`, or `icon` (strict Zod validation; at least one field required; `type` is immutable to protect financial history). Rejects duplicate `(name, type)` with `409`. Returns `200` with `{ category }`. |
| `PATCH` | `/api/categories/:id/restore` | Protected | Required | Restores an archived category belonging to `req.user.id` by setting `isArchived = false`. Returns `200` with `{ category }`. |
| `DELETE` | `/api/categories/:id` | Protected | Required | Archives the category (`isArchived = true`, returns `{ action: "archived", category }`) if referenced by any transaction, budget, or recurring expense without altering linked records; physically deletes it (`{ action: "deleted", category }`) only when completely unused. |

### 3.4 Transactions — Income, Expenses, Refunds & Adjustments (`/api/transactions`) *(Implemented)*
| Method | Endpoint | Auth | CSRF | Description |
| :--- | :--- | :---: | :---: | :--- |
| `GET` | `/api/transactions` | Protected | No | Lists transactions owned by `req.user.id` with strict query validation: pagination (`page` >= 1, `limit` 1–100), date sorting (`sortOrder=asc\|desc`), and optional filters (`type=INCOME\|EXPENSE`, `kind=STANDARD\|REFUND\|ADJUSTMENT`, `categoryId` UUID, `startDate` & `endDate` in `YYYY-MM-DD`; no text-search or uncategorized-only query parameter). `transaction_date` is PostgreSQL `DATE` (`@db.Date`) with **no time-of-day component**; date filters use inclusive UTC-midnight boundaries (`gte: startDate`, `lt: nextDay(endDate)`), rejecting `startDate > endDate` and invalid calendar dates (`400`). Returns `200` with `{ transactions, pagination: { page, limit, total, totalPages, hasNextPage, hasPreviousPage } }`. |
| `POST` | `/api/transactions` | Protected | Required | Creates a transaction strictly for `req.user.id` (rejects spoofed `userId` and unknown keys). Accepts exact decimal strings (`originalAmount`, optional `exchangeRate` / `convertedAmount`) processed with `Prisma.Decimal` (never JS floats). Enforces `STANDARD` (`> 0`), `REFUND` (`EXPENSE`, `< 0`, requires a user-owned `STANDARD EXPENSE` `parentTransactionId`, cumulative refund cap serialized via PostgreSQL `FOR UPDATE`), `ADJUSTMENT` (`!= 0`), category ownership/type/unarchived rules, and same-user active `recurringExpenseId` (`EXPENSE` only; inactive rejected `400`). Multi-currency rules: cross-currency without `exchangeRate` stores `null` without inventing `1`; when `exchangeRate` is supplied and `convertedAmount` is omitted, the backend computes exact `convertedAmount` in `Prisma.Decimal`. Refund currency rules: if all refunds share the parent's `originalCurrency`, cumulative totals are validated directly in `originalCurrency`; if any refund uses a different `originalCurrency`, both parent and refunds require valid non-null `convertedAmount` values in a shared `baseCurrency` (`400` otherwise). Returns `201` with `{ transaction }`. |
| `GET` | `/api/transactions/:id` | Protected | No | Fetches a single transaction strictly matching `(id, req.user.id)`. Returns `200` with `{ transaction }` (`404` if missing or owned by another user). |
| `PATCH` | `/api/transactions/:id` | Protected | Required | Partially updates permitted fields inside a locked PostgreSQL transaction (at least one field required; omitted keys are preserved while explicit `null` clears nullable fields), re-validating full resulting financial rules (`Prisma.Decimal` recomputation, cumulative refund limits on refund edits, and child-refund coverage on parent edits), preventing self-parenting, and validating changed references (existing archived categories or inactive recurring links remain valid if unchanged). Never accepts `userId` and never silently modifies or deletes child transactions. Returns `200` with `{ transaction }`. |
| `DELETE` | `/api/transactions/:id` | Protected | Required | Deletes a user-owned transaction and returns `200` with `{ transaction }`. Returns `409 Conflict` if child refund/adjustment transactions reference it (`ON DELETE NO ACTION`); never cascade-deletes unrelated records. |

### 3.5 Budgets (`/api/budgets`) *(Implemented — Monthly Budgets Only)*
| Method | Endpoint | Auth | CSRF | Description |
| :--- | :--- | :---: | :---: | :--- |
| `GET` | `/api/budgets` | Protected | No | Lists monthly budgets owned by `req.user.id` with optional filters (`month` integer `1–12`, `year` integer `2000–2100`, `categoryId` UUID, `scope=overall\|category`; cannot combine `scope=overall` with `categoryId`). Returns `200` with `{ budgets }`, each including live `summary` metrics computed in `Prisma.Decimal`. |
| `POST` | `/api/budgets` | Protected | Required | Creates a monthly budget (no standalone annual budgets): JSON integer `month` (`1–12`), JSON integer `year` (`2000–2100`), positive decimal string `limitAmount`, optional `categoryId` (`null`/omitted = overall monthly budget), optional `currency` (defaults to `req.user.baseCurrency`), and optional JSON integer `alertThresholdPercent` (`1–100`, defaults to `80`). Enforces an owned, unarchived `EXPENSE` category and prevents duplicates (including concurrent overall/categorized duplicates via `P2002` -> `409`). Returns `201` with `{ budget }` including `summary`. |
| `GET` | `/api/budgets/:id` | Protected | No | Retrieves one budget strictly owned by `req.user.id` (`404` if missing or owned by another user) with live `summary`. |
| `PATCH` | `/api/budgets/:id` | Protected | Required | Partially updates permitted fields (`categoryId`, `month`, `year`, `limitAmount`, `currency`, `alertThresholdPercent`; at least one field required; omitted keys are preserved while explicit `categoryId: null` switches a category budget to an overall budget; an unchanged archived `EXPENSE` category remains valid). Re-validates ownership/category rules and duplicates (`409`), and returns `200` with `{ budget }` and recalculated `summary`. Never accepts `userId`. |
| `DELETE` | `/api/budgets/:id` | Protected | Required | Deletes a budget strictly owned by `req.user.id` (`404` if missing or owned by another user) and returns `200` with `{ budget }` containing core budget properties (without `category` or `summary`). |

**Budget Spending Summary Rules (`summary` object):**
- Period matching uses half-open UTC calendar-month bounds `[YYYY-MM-01, nextMonth-01)` on PostgreSQL `DATE` (`transaction_date`).
- Includes only `req.user.id`'s `EXPENSE` transactions (`STANDARD` adds, `REFUND` reduces, `ADJUSTMENT` adds signed amount); `INCOME` and other users' transactions are excluded.
- Category budgets aggregate only `tx.categoryId === budget.categoryId`; overall budgets (`categoryId = null`) aggregate all eligible expenses across categories (each transaction counted once).
- Multi-currency safety: uses `tx.originalAmount` when `tx.originalCurrency === budget.currency`, else `tx.convertedAmount` when `tx.baseCurrency === budget.currency && tx.convertedAmount !== null`; unconverted foreign expenses are excluded and counted in `excludedUnconvertedCount`.
- All arithmetic uses `Prisma.Decimal` (zero JS floats), returning exact strings `limitAmount`, `spentAmount`, `remainingAmount`, `percentageUsed`, booleans `isAlertThresholdReached` (`spent * 100 >= limit * alertThresholdPercent`) and `isExceeded` (`spent > limit`), plus `eligibleTransactionCount` and `excludedUnconvertedCount`.

### 3.6 Recurring Expenses (`/api/recurring-expenses`) *(Implemented)*
| Method | Endpoint | Auth | CSRF | Description |
| :--- | :--- | :---: | :---: | :--- |
| `GET` | `/api/recurring-expenses` | Protected | No | Lists recurring expenses owned by `req.user.id` with optional filters (`frequency=DAILY\|WEEKLY\|MONTHLY\|YEARLY`, `isActive=true\|false`, `categoryId` UUID; no pagination, search, or sort query parameters). Ordered by `isActive DESC`, `nextDueDate ASC`, `title ASC`. Returns `200` with `{ recurringExpenses }`. |
| `POST` | `/api/recurring-expenses` | Protected | Required | Creates a recurring expense strictly for `req.user.id`: required `title` (1–120), positive decimal string `amount`, `frequency` (`DAILY\|WEEKLY\|MONTHLY\|YEARLY`), `startDate` (`YYYY-MM-DD`); optional `description` (≤255 or `null`), `currency` (defaults to `req.user.baseCurrency`), `endDate` (`YYYY-MM-DD` or `null`), `nextDueDate` (`YYYY-MM-DD`, defaults to `startDate`), `categoryId` (owned unarchived `EXPENSE` UUID or `null`), and boolean `isActive` (defaults to `true`). Enforces `endDate >= startDate` and `nextDueDate >= startDate`. Returns `201` with `{ recurringExpense }`. |
| `GET` | `/api/recurring-expenses/:id` | Protected | No | Retrieves one recurring expense strictly matching `(id, req.user.id)` (`404` if missing or owned by another user). Returns `200` with `{ recurringExpense }`. |
| `PATCH` | `/api/recurring-expenses/:id` | Protected | Required | Partially updates permitted fields (at least one field required; omitted keys are preserved while explicit `null` clears `description`, `endDate`, or `categoryId`; unchanged archived `EXPENSE` categories remain valid; supports direct `{ isActive: true \| false }` toggling), re-validating the complete resulting state (`amount > 0`, `endDate >= startDate`, `nextDueDate >= startDate`, and changed category ownership/unarchived/`EXPENSE` type). Never accepts `userId`. Returns `200` with `{ recurringExpense }`. |
| `DELETE` | `/api/recurring-expenses/:id` | Protected | Required | Deactivates the recurring expense (`isActive = false`, returns `200` with `{ action: "deactivated", recurringExpense }`) if linked transactions exist without altering or deleting any transactions; physically deletes it (`200` with `{ action: "deleted", recurringExpense }`) only when unused. Handles concurrent link (`P2003` -> deactivate) and concurrent delete (`P2025` -> `404`) safely. |

**Recurring Expenses Scope Note:** Endpoints manage scheduled recurring expense records only — there is no automatic transaction generation, automatic payment processing, or reminder/notification service.

### 3.7 Spending Reports & Analytics (`/api/reports`) *(Implemented — Read-Only)*
| Method | Endpoint | Auth | CSRF | Description |
| :--- | :--- | :---: | :---: | :--- |
| `GET` | `/api/reports/summary` | Protected | No | Read-only monthly/period summary returning `{ currency, period: { startDate, endDate }, totals: { totalIncome, totalExpense, netCashflow, savingsRatePercent }, counts: { totalEligibleTransactions, incomeTransactions, expenseTransactions, excludedUnconvertedCount }, excludedByCurrency }`. Each `excludedByCurrency` row contains `{ currency, incomeCount, expenseCount, totalIncomeOriginal, totalExpenseOriginal }`. Optional query params: `startDate` & `endDate` (`YYYY-MM-DD`, must both be provided or both omitted; defaults to current UTC calendar month), `currency` (defaults to `req.user.baseCurrency`). |
| `GET` | `/api/reports/by-category` | Protected | No | Read-only category breakdown returning `{ currency, type, period: { startDate, endDate }, totalAmount, totalTransactionCount, excludedUnconvertedCount, excludedByCurrency, categories }`. Each `excludedByCurrency` row contains `{ currency, transactionCount, totalOriginalAmount }` scoped to `type`. Optional query params: `startDate` & `endDate` (both or neither; defaults to current UTC calendar month), `currency` (defaults to `req.user.baseCurrency`), `type=EXPENSE\|INCOME` (defaults to `EXPENSE`). Preserves archived categories (`isArchived: true`) and groups null-category rows into `"Uncategorized"` (`categoryId: null`). Sorted descending by exact decimal `totalAmount`. |
| `GET` | `/api/reports/monthly-trend` | Protected | No | Read-only monthly trend returning `{ currency, period: { startDate, endDate }, totals: { totalIncome, totalExpense, netCashflow }, excludedUnconvertedCount, excludedByCurrency, months }` where `months` are zero-filled calendar-month buckets (`year`, `month`, `label: "YYYY-MM"`, `totalIncome`, `totalExpense`, `netCashflow`, `transactionCount`, `excludedUnconvertedCount`) and `excludedByCurrency` rows use `{ currency, incomeCount, expenseCount, totalIncomeOriginal, totalExpenseOriginal }`. Query modes: omit date filters for current UTC calendar year (12 buckets), pass `?year=YYYY` (`2000–2100`, 12 buckets), or pass `?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` (up to 24 calendar-month buckets; cannot combine with `year`). Optional `currency`. |

**Reports & Analytics Financial & Query Rules:**
- **Strict Query Validation:** All three read-only endpoints enforce strict Zod query schemas (`.strict()`), rejecting unknown parameters, `userId`, invalid calendar dates (e.g., `2026-02-30`), half-ranges (`startDate` without `endDate` or vice versa), inverted ranges (`startDate > endDate`), mixing `year` with `startDate`/`endDate`, and custom monthly-trend ranges exceeding 24 calendar months (`400 Bad Request`).
- **Calendar-Date Filtering:** Uses inclusive calendar-date filtering on PostgreSQL `DATE` (`transaction_date`) via half-open UTC-midnight boundaries `[startDate, nextDay(endDate))`. The frontend sends explicit browser-local calendar ranges and years so users are not affected by UTC midnight rollover defaults.
- **Multi-Currency Safety (Consistent with Budgets API):** For target `currency`, includes `tx.originalAmount` when `tx.originalCurrency === currency`, else `tx.convertedAmount` when `tx.baseCurrency === currency && tx.convertedAmount !== null`. Unconverted foreign transactions are never invented, guessed, or combined across currencies; they are excluded from target totals, counted in `excludedUnconvertedCount`, and summarized per original currency in `excludedByCurrency`.
- **Signed Transaction Semantics & Exact Math:** Respects `STANDARD` (`> 0`), `REFUND` (`< 0`, reduces expense), and `ADJUSTMENT` (signed). All monetary and percentage calculations use PostgreSQL `NUMERIC` aggregation and `Prisma.Decimal` (`ROUND_HALF_UP` to 2 decimal places; zero JS float arithmetic). `savingsRatePercent` is `null` when `totalIncome <= 0`; category `percentageOfTotal` is `null` when overall `totalAmount <= 0` or the category's net `totalAmount <= 0`.

---

## 4. HTTP Status Code Standards

| Code | Meaning |
| :--- | :--- |
| `200 OK` | Request succeeded (`GET`, `PATCH`, `DELETE`). |
| `201 Created` | Resource successfully created (`POST`). |
| `400 Bad Request` | Invalid input (Zod validation failed). |
| `401 Unauthorized` | Missing, expired, or invalid JWT authentication cookie. |
| `403 Forbidden` | Invalid/missing CSRF token on a state-changing request, or authenticated user attempted to access another user's resource. |
| `404 Not Found` | Requested record does not exist. |
| `409 Conflict` | Duplicate resource (e.g., email already registered or duplicate monthly budget). |
| `500 Internal Server Error` | Unexpected server error (safe generic message returned; stack traces hidden in production). |
