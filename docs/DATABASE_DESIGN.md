# Database Design — Smart Expense Tracker Web App

> **Phase:** Phase 2 — Finalized Relational Schema & Migration Readiness Review  
> **Database:** PostgreSQL (`provider = "postgresql"`)  
> **ORM:** Prisma (`src/backend/prisma/schema.prisma`)  
> **Default Currency:** `INR` (multi-currency supported)  
> **Data Policy:** Synthetic financial data only — no real banking credentials or account numbers.  
> **Migration Status:** Initial migration (`20261205064511_init`) and case-insensitive category uniqueness migration (`20261205071030_category_case_insensitive_unique`) applied and verified on PostgreSQL 17.12.

---

## 1. Plain-Language Overview of Entities & Relationships

Think of the database as five neatly organized notebooks, all locked to a specific user:

1. **User (`users`):** The account owner. Stores login info (with a safely hashed password) and their preferred base currency (defaults to `INR`).
2. **Category (`categories`):** Labels created by the user to organize money flows, such as *Salary* (`INCOME`) or *Groceries* and *Rent* (`EXPENSE`).
3. **Transaction (`transactions`):** Every individual money event — income, expenses, refunds, or adjustments. Each transaction records the exact amount in its original currency and, when a valid exchange rate is available, its converted amount in the user's base currency.
4. **Budget (`budgets`):** A monthly spending limit set by a user — either for a **specific expense category** (`category_id` set) OR as a single **overall uncategorized monthly budget** (`category_id = NULL`).
5. **RecurringExpense (`recurring_expenses`):** A schedule for repeat bills like rent, broadband, or subscriptions, tracking how often they repeat and when they are next due.

### How They Connect (With Database-Enforced Isolation)
- **One User -> Many Categories, Transactions, Budgets, RecurringExpenses:** Every financial record has a required `user_id` referencing `users(id)` (`ON DELETE CASCADE`).
- **Composite Foreign Keys for Same-User Ownership:** Every cross-entity reference (`category_id`, `recurring_expense_id`, `parent_transaction_id`) uses a **composite foreign key paired with `user_id`** referencing `(id, user_id)` on the target table. PostgreSQL makes it impossible for User A to reference User B's category, recurring expense, or parent transaction.

---

## 2. Entity-Relationship Diagram

```mermaid
erDiagram
    USERS ||--o{ CATEGORIES : "owns (user_id)"
    USERS ||--o{ TRANSACTIONS : "records (user_id)"
    USERS ||--o{ BUDGETS : "sets (user_id)"
    USERS ||--o{ RECURRING_EXPENSES : "schedules (user_id)"
    CATEGORIES ||--o{ TRANSACTIONS : "classifies (category_id, user_id)"
    CATEGORIES ||--o{ BUDGETS : "scopes optional (category_id, user_id)"
    CATEGORIES ||--o{ RECURRING_EXPENSES : "classifies (category_id, user_id)"
    RECURRING_EXPENSES ||--o{ TRANSACTIONS : "generates (recurring_expense_id, user_id)"
    TRANSACTIONS ||--o{ TRANSACTIONS : "parent (parent_transaction_id, user_id)"

    USERS {
        uuid id PK
        varchar name
        varchar email UK
        varchar password_hash
        enum base_currency "default INR"
        timestamptz created_at
        timestamptz updated_at
    }

    CATEGORIES {
        uuid id PK
        uuid user_id FK "UK(id,user_id)"
        varchar name
        enum type "INCOME | EXPENSE"
        varchar color "nullable"
        varchar icon "nullable"
        boolean is_default "default false"
        boolean is_archived "default false"
        timestamptz created_at
        timestamptz updated_at
    }

    TRANSACTIONS {
        uuid id PK
        uuid user_id FK "UK(id,user_id)"
        uuid category_id FK "nullable, composite FK"
        uuid recurring_expense_id FK "nullable, composite FK"
        uuid parent_transaction_id FK "nullable, composite self-FK"
        enum type "INCOME | EXPENSE"
        enum kind "STANDARD | REFUND | ADJUSTMENT"
        decimal original_amount "DECIMAL(14,2)"
        enum original_currency "default INR"
        enum base_currency "default INR"
        decimal converted_amount "DECIMAL(14,2), nullable"
        decimal exchange_rate "DECIMAL(18,8), nullable"
        date exchange_rate_date "nullable"
        date transaction_date
        varchar description
        text notes "nullable"
        varchar payment_method "nullable"
        timestamptz created_at
        timestamptz updated_at
    }

    BUDGETS {
        uuid id PK
        uuid user_id FK
        uuid category_id FK "nullable (NULL = overall budget), composite FK"
        int month "1-12"
        int year "2000-2100"
        decimal limit_amount "DECIMAL(14,2)"
        enum currency "default INR"
        int alert_threshold_percent "1-100, default 80"
        timestamptz created_at
        timestamptz updated_at
    }

    RECURRING_EXPENSES {
        uuid id PK
        uuid user_id FK "UK(id,user_id)"
        uuid category_id FK "nullable, composite FK"
        varchar title
        varchar description "nullable"
        decimal amount "DECIMAL(14,2)"
        enum currency "default INR"
        enum frequency "DAILY | WEEKLY | MONTHLY | YEARLY"
        date start_date
        date end_date "nullable"
        date next_due_date
        boolean is_active "default true"
        timestamptz created_at
        timestamptz updated_at
    }
```

---

## 3. Enums

| Enum | Values | Purpose |
| :--- | :--- | :--- |
| `CurrencyCode` | `INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`, `CAD`, `AUD`, `JPY` | Supported ISO-4217 currencies (`INR` is the default). |
| `TransactionType` | `INCOME`, `EXPENSE` | Strictly separates inflows from outflows. |
| `TransactionKind` | `STANDARD`, `REFUND`, `ADJUSTMENT` | Distinguishes normal entries from refunds and signed adjustments. |
| `RecurrenceFrequency` | `DAILY`, `WEEKLY`, `MONTHLY`, `YEARLY` | Scheduling intervals for recurring expenses. |

---

## 4. Detailed Table Specifications

### 4.1 `users` (Model: `User`)
- **Primary Key:** `id` (`UUID`)
- **Unique Constraints:** `email`
- **Required Fields:** `name`, `email`, `password_hash`, `base_currency` (default `INR`), `created_at`, `updated_at`
- **Optional Fields:** None

### 4.2 `categories` (Model: `Category`)
- **Primary Key:** `id` (`UUID`)
- **Foreign Keys:** `user_id -> users(id)` (`ON DELETE CASCADE`)
- **Unique Constraints:**
  - `(id, user_id)` — composite target key enabling tenant-isolated foreign keys from child tables.
  - `(user_id, name, type)` — Prisma-managed unique constraint.
  - `(user_id, LOWER(name), type)` (`categories_user_id_lower_name_type_key`) — PostgreSQL functional unique index managed via custom SQL migration (`20261205071030_category_case_insensitive_unique`) because Prisma's schema syntax does not natively express functional `LOWER("name")` indexes. Guarantees race-free case-insensitive uniqueness under concurrent requests while allowing different users or different category types (`INCOME` vs `EXPENSE`) to share a name.
- **Required Fields:** `user_id`, `name`, `type`, `is_default` (default `false`), `is_archived` (default `false`), `created_at`, `updated_at`
- **Optional Fields:** `color`, `icon`
- **Indexes:** `(user_id, type, is_archived)`

### 4.3 `transactions` (Model: `Transaction`)
- **Primary Key:** `id` (`UUID`)
- **Unique Constraints:** `(id, user_id)` — enables composite self-FK for `parent_transaction_id`.
- **Foreign Keys:**
  - `user_id -> users(id)` (`ON DELETE CASCADE`)
  - `(category_id, user_id) -> categories(id, user_id)` (`ON DELETE NO ACTION`)
  - `(recurring_expense_id, user_id) -> recurring_expenses(id, user_id)` (`ON DELETE NO ACTION`)
  - `(parent_transaction_id, user_id) -> transactions(id, user_id)` (`ON DELETE NO ACTION`)
- **Required Fields:** `user_id`, `type`, `kind` (default `STANDARD`), `original_amount`, `original_currency` (default `INR`), `base_currency` (default `INR`), `transaction_date`, `description`, `created_at`, `updated_at`
- **Optional Fields:** `category_id`, `recurring_expense_id`, `parent_transaction_id`, `converted_amount`, `exchange_rate`, `exchange_rate_date`, `notes`, `payment_method`
- **Indexes:**
  - `(user_id, transaction_date)` — monthly ledger & date-range queries
  - `(user_id, type, transaction_date)` — income vs. expense summaries
  - `(category_id, user_id)` — supports composite FK & category aggregations
  - `(parent_transaction_id, user_id)` — supports composite self-FK & refund lookups
  - `(recurring_expense_id, user_id)` — supports composite FK & recurring history

### 4.4 `budgets` (Model: `Budget`)
- **Primary Key:** `id` (`UUID`)
- **Foreign Keys:**
  - `user_id -> users(id)` (`ON DELETE CASCADE`)
  - `(category_id, user_id) -> categories(id, user_id)` (`ON DELETE NO ACTION`)
- **Unique Constraints:**
  - Prisma `@@unique([userId, categoryId, month, year])` — prevents duplicate category-specific budgets (`category_id IS NOT NULL`).
  - **PostgreSQL Partial Unique Index (in initial migration SQL):** `budgets_user_month_year_uncategorized_key` on `(user_id, month, year) WHERE category_id IS NULL` — prevents duplicate overall uncategorized budgets for the same user, month, and year despite PostgreSQL treating `NULL != NULL` in standard unique indexes.
- **Required Fields:** `user_id`, `month`, `year`, `limit_amount`, `currency` (default `INR`), `alert_threshold_percent` (default `80`), `created_at`, `updated_at`
- **Optional Fields:** `category_id` (`NULL` represents an overall monthly budget across all expenses)
- **Indexes:** `(user_id, year, month)`, `(category_id, user_id)`

### 4.5 `recurring_expenses` (Model: `RecurringExpense`)
- **Primary Key:** `id` (`UUID`)
- **Unique Constraints:** `(id, user_id)` — composite target key for `transactions(recurring_expense_id, user_id)`.
- **Foreign Keys:**
  - `user_id -> users(id)` (`ON DELETE CASCADE`)
  - `(category_id, user_id) -> categories(id, user_id)` (`ON DELETE NO ACTION`)
- **Required Fields:** `user_id`, `title`, `amount`, `currency` (default `INR`), `frequency`, `start_date`, `next_due_date`, `is_active` (default `true`), `created_at`, `updated_at`
- **Optional Fields:** `category_id`, `description`, `end_date`
- **Indexes:** `(user_id, is_active, next_due_date)`, `(category_id, user_id)`

---

## 5. Database-Level User Data Isolation & `ON DELETE` Design

### Why Composite Foreign Keys Matter
With single-column foreign keys (`category_id -> categories(id)`), a bug in application code could accidentally link User A's transaction to User B's category. By adding `@@unique([id, userId])` on `Category`, `RecurringExpense`, and `Transaction`, and using composite foreign keys:
- `(category_id, user_id) -> categories(id, user_id)`
- `(recurring_expense_id, user_id) -> recurring_expenses(id, user_id)`
- `(parent_transaction_id, user_id) -> transactions(id, user_id)`

PostgreSQL enforces same-user ownership directly at the database engine level:
- Because PostgreSQL uses `MATCH SIMPLE` by default, nullable references (`category_id IS NULL`, etc.) remain completely valid.
- Whenever a reference ID is non-null, PostgreSQL guarantees the referenced row belongs to the **exact same `user_id`**.

### Why `ON DELETE NO ACTION` on Composite FKs (Instead of `SetNull` or `Cascade`)
1. **`ON DELETE SET NULL` is invalid on composite FKs containing `user_id NOT NULL`:** Standard SQL `ON DELETE SET NULL` attempts to nullify *all* columns in the FK, which would violate `user_id NOT NULL` (and is rejected by Prisma).
2. **Protects financial ledger history:** Unlike `ON DELETE CASCADE`, deleting a `Category`, `RecurringExpense`, or original `Transaction` cannot silently delete dependent financial records. Historical transactions keep their original category and recurring-expense references intact rather than being unlinked.
3. **Clean user deletion:** `ON DELETE NO ACTION` defers its referential check until the end of the SQL statement. When `DELETE FROM users WHERE id = $1` runs, all four `user_id` `ON DELETE CASCADE` rules remove the user's rows in the same statement, so the statement completes cleanly.

### Category & RecurringExpense Deletion Rules
- **Category (`is_archived`, default `false`):**
  - **Archive (when referenced):** If a category is referenced by any `Transaction`, `Budget`, or `RecurringExpense`, deleting it archives the category (`is_archived = true`) instead of physically deleting it. Historical transactions, budgets, and spending reports continue displaying the category accurately, while dropdowns for new records filter by `is_archived = false`.
  - **Restore:** An archived category can be restored at any time by setting `is_archived = false`. Because `(user_id, name, type)` remains unique, attempting to recreate an archived category with the same name and type prompts restoration rather than creating duplicates.
  - **Physical delete (only when unused):** If a category has zero linked transactions, budgets, or recurring expenses, it may be physically deleted (`ON DELETE NO ACTION` permits this cleanly).
- **RecurringExpense (`is_active`, default `true`):**
  - **Deactivate (when referenced):** If any `Transaction` references a recurring expense (`recurring_expense_id`), deleting it deactivates the schedule (`is_active = false`) instead of physically deleting it, preserving transaction history while stopping future reminders/generations.
  - **Physical delete (only when unused):** If no transactions reference the recurring expense, it may be physically deleted.

---

## 6. Financial Data Accuracy Rules

1. **Exact PostgreSQL `DECIMAL` Types:**
   - All money fields (`original_amount`, `converted_amount`, `limit_amount`, `amount`) use PostgreSQL `DECIMAL(14, 2)`.
   - `exchange_rate` uses `DECIMAL(18, 8)`.
   - Zero `Float` columns exist anywhere in the schema.
2. **Zero JavaScript Floating-Point Math:**
   - All financial totals, budget calculations, and currency conversions use PostgreSQL `DECIMAL` aggregations or `Prisma.Decimal` (`decimal.js`) — never JS `Number` / `parseFloat` arithmetic.
3. **Original & Base Currency Preservation:**
   - Default currency is `INR`; users may choose any supported `CurrencyCode`.
   - Every transaction stores `original_amount`, `original_currency`, and a snapshot of `base_currency`.
4. **Strict Exchange-Rate Handling (Never Assume `1`):**
   - Same currency (`original_currency = base_currency`): `exchange_rate = 1` and `converted_amount = original_amount`.
   - Cross-currency (`original_currency <> base_currency`) with a valid rate: both `exchange_rate > 0` and `converted_amount` are stored together (plus `exchange_rate_date`).
   - Cross-currency with **no valid rate available**: `exchange_rate`, `exchange_rate_date`, and `converted_amount` stay **`NULL`**. The schema has no `@default(1)` on `exchange_rate`.
5. **Clear Income vs. Expense & Refund / Negative Adjustment Rules:**
   - `STANDARD`: `original_amount > 0` (for both `INCOME` and `EXPENSE`).
   - `REFUND`: `type = 'EXPENSE'` and `original_amount < 0` (reduces net category spend and budget usage without inflating income; optionally references `parent_transaction_id`).
   - `ADJUSTMENT`: `original_amount <> 0` (positive or negative correction for `INCOME` or `EXPENSE`, optionally referencing `parent_transaction_id`).
   - When `converted_amount` is present, its sign must match `original_amount`.

---

## 7. Migration Readiness — Required Custom PostgreSQL SQL Constraints

Prisma's `schema.prisma` does not natively emit `CHECK` constraints or partial unique indexes (`WHERE ...`). Therefore, when PostgreSQL is available and we create the initial migration, we **must** run:

```bash
npx --prefix src/backend prisma migrate dev --create-only --name init
```

Then append the exact SQL block below to the generated `src/backend/prisma/migrations/<timestamp>_init/migration.sql` file **before** applying the migration with `npx --prefix src/backend prisma migrate dev`:

```sql
-- =============================================================================
-- Custom PostgreSQL Constraints & Partial Unique Index (Initial Migration)
-- =============================================================================

-- 1. Budget NULL Uniqueness: allow at most ONE overall uncategorized budget
--    (category_id IS NULL) per user, month, and year.
CREATE UNIQUE INDEX "budgets_user_month_year_uncategorized_key"
  ON "budgets" ("user_id", "month", "year")
  WHERE "category_id" IS NULL;

-- 2. Budget Validation CHECK Constraints
ALTER TABLE "budgets"
  ADD CONSTRAINT "chk_budgets_month_valid"
  CHECK ("month" BETWEEN 1 AND 12);

ALTER TABLE "budgets"
  ADD CONSTRAINT "chk_budgets_year_valid"
  CHECK ("year" BETWEEN 2000 AND 2100);

ALTER TABLE "budgets"
  ADD CONSTRAINT "chk_budgets_limit_amount_positive"
  CHECK ("limit_amount" > 0);

ALTER TABLE "budgets"
  ADD CONSTRAINT "chk_budgets_alert_threshold_valid"
  CHECK ("alert_threshold_percent" BETWEEN 1 AND 100);

-- 3. RecurringExpense Validation CHECK Constraints
ALTER TABLE "recurring_expenses"
  ADD CONSTRAINT "chk_recurring_expenses_amount_positive"
  CHECK ("amount" > 0);

ALTER TABLE "recurring_expenses"
  ADD CONSTRAINT "chk_recurring_expenses_dates_valid"
  CHECK (
    ("end_date" IS NULL OR "end_date" >= "start_date")
    AND "next_due_date" >= "start_date"
  );

-- 4. Transaction Amount Sign, Refund & Adjustment CHECK Constraints
ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_standard_amount_positive"
  CHECK ("kind" <> 'STANDARD' OR "original_amount" > 0);

ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_refund_rules"
  CHECK ("kind" <> 'REFUND' OR ("type" = 'EXPENSE' AND "original_amount" < 0));

ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_adjustment_nonzero"
  CHECK ("kind" <> 'ADJUSTMENT' OR "original_amount" <> 0);

ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_converted_sign_matches"
  CHECK (
    "converted_amount" IS NULL
    OR ("original_amount" > 0 AND "converted_amount" > 0)
    OR ("original_amount" < 0 AND "converted_amount" < 0)
  );

ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_no_self_parent"
  CHECK ("parent_transaction_id" IS NULL OR "parent_transaction_id" <> "id");

-- 5. Transaction Exchange-Rate & Multi-Currency Consistency CHECK Constraints
ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_exchange_rate_positive"
  CHECK ("exchange_rate" IS NULL OR "exchange_rate" > 0);

ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_conversion_pair"
  CHECK (
    ("exchange_rate" IS NULL AND "converted_amount" IS NULL)
    OR ("exchange_rate" IS NOT NULL AND "converted_amount" IS NOT NULL)
  );

ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_same_currency_conversion"
  CHECK (
    "original_currency" <> "base_currency"
    OR ("exchange_rate" = 1 AND "converted_amount" = "original_amount")
  );

ALTER TABLE "transactions"
  ADD CONSTRAINT "chk_transactions_exchange_rate_date_requires_rate"
  CHECK ("exchange_rate_date" IS NULL OR "exchange_rate" IS NOT NULL);
```

### Custom Functional Unique Index Migration (`20261205071030_category_case_insensitive_unique`)

Because Prisma's schema language does not natively express functional indexes using `LOWER("name")`, case-insensitive category uniqueness under concurrency is managed through a dedicated custom SQL migration (`src/backend/prisma/migrations/20261205071030_category_case_insensitive_unique/migration.sql`):

```sql
CREATE UNIQUE INDEX "categories_user_id_lower_name_type_key"
  ON "categories" ("user_id", LOWER("name"), "type");
```

Prisma's existing `@@unique([userId, name, type])` constraint remains intact, and violations of `categories_user_id_lower_name_type_key` surface as Prisma error `P2002`, which `category.service.js` maps to HTTP `409 Conflict`.

---

## 8. Prisma & Environment Configuration

- **Prisma Schema:** `src/backend/prisma/schema.prisma`
- **Backend Package:** `src/backend/package.json` (`@prisma/client`, `dotenv`, devDependency `prisma`)
- **Environment Loader & Validator:** `src/backend/src/config/env.js` — loads `.env`, validates `DATABASE_URL` protocol (`postgresql://` / `postgres://`), defaults currency to `INR`, and redacts passwords via `maskDatabaseUrl()`.
- **Database Client Module:** `src/backend/src/config/db.js` — exports lazy singleton `getPrismaClient()`, explicit `checkDatabaseConnection()`, and `disconnectDatabase()`.
- **Environment Template:** `.env.example` documents `DATABASE_URL`, `DEFAULT_CURRENCY=INR`, and cookie/JWT variables with placeholder values only.
