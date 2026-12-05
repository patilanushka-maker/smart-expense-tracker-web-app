-- CreateEnum
CREATE TYPE "CurrencyCode" AS ENUM ('INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD', 'JPY');

-- CreateEnum
CREATE TYPE "TransactionType" AS ENUM ('INCOME', 'EXPENSE');

-- CreateEnum
CREATE TYPE "TransactionKind" AS ENUM ('STANDARD', 'REFUND', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "RecurrenceFrequency" AS ENUM ('DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "password_hash" VARCHAR(255) NOT NULL,
    "base_currency" "CurrencyCode" NOT NULL DEFAULT 'INR',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categories" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "type" "TransactionType" NOT NULL,
    "color" VARCHAR(20),
    "icon" VARCHAR(50),
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_archived" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "transactions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category_id" UUID,
    "recurring_expense_id" UUID,
    "parent_transaction_id" UUID,
    "type" "TransactionType" NOT NULL,
    "kind" "TransactionKind" NOT NULL DEFAULT 'STANDARD',
    "original_amount" DECIMAL(14,2) NOT NULL,
    "original_currency" "CurrencyCode" NOT NULL DEFAULT 'INR',
    "base_currency" "CurrencyCode" NOT NULL DEFAULT 'INR',
    "converted_amount" DECIMAL(14,2),
    "exchange_rate" DECIMAL(18,8),
    "exchange_rate_date" DATE,
    "transaction_date" DATE NOT NULL,
    "description" VARCHAR(255) NOT NULL,
    "notes" TEXT,
    "payment_method" VARCHAR(50),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budgets" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category_id" UUID,
    "month" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "limit_amount" DECIMAL(14,2) NOT NULL,
    "currency" "CurrencyCode" NOT NULL DEFAULT 'INR',
    "alert_threshold_percent" INTEGER NOT NULL DEFAULT 80,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_expenses" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "category_id" UUID,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(255),
    "amount" DECIMAL(14,2) NOT NULL,
    "currency" "CurrencyCode" NOT NULL DEFAULT 'INR',
    "frequency" "RecurrenceFrequency" NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE,
    "next_due_date" DATE NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "recurring_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "categories_user_id_type_is_archived_idx" ON "categories"("user_id", "type", "is_archived");

-- CreateIndex
CREATE UNIQUE INDEX "categories_id_user_id_key" ON "categories"("id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "categories_user_id_name_type_key" ON "categories"("user_id", "name", "type");

-- CreateIndex
CREATE INDEX "transactions_user_id_transaction_date_idx" ON "transactions"("user_id", "transaction_date");

-- CreateIndex
CREATE INDEX "transactions_user_id_type_transaction_date_idx" ON "transactions"("user_id", "type", "transaction_date");

-- CreateIndex
CREATE INDEX "transactions_category_id_user_id_idx" ON "transactions"("category_id", "user_id");

-- CreateIndex
CREATE INDEX "transactions_parent_transaction_id_user_id_idx" ON "transactions"("parent_transaction_id", "user_id");

-- CreateIndex
CREATE INDEX "transactions_recurring_expense_id_user_id_idx" ON "transactions"("recurring_expense_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "transactions_id_user_id_key" ON "transactions"("id", "user_id");

-- CreateIndex
CREATE INDEX "budgets_user_id_year_month_idx" ON "budgets"("user_id", "year", "month");

-- CreateIndex
CREATE INDEX "budgets_category_id_user_id_idx" ON "budgets"("category_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "budgets_user_id_category_id_month_year_key" ON "budgets"("user_id", "category_id", "month", "year");

-- CreateIndex
CREATE INDEX "recurring_expenses_user_id_is_active_next_due_date_idx" ON "recurring_expenses"("user_id", "is_active", "next_due_date");

-- CreateIndex
CREATE INDEX "recurring_expenses_category_id_user_id_idx" ON "recurring_expenses"("category_id", "user_id");

-- CreateIndex
CREATE UNIQUE INDEX "recurring_expenses_id_user_id_key" ON "recurring_expenses"("id", "user_id");

-- AddForeignKey
ALTER TABLE "categories" ADD CONSTRAINT "categories_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_category_id_user_id_fkey" FOREIGN KEY ("category_id", "user_id") REFERENCES "categories"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_recurring_expense_id_user_id_fkey" FOREIGN KEY ("recurring_expense_id", "user_id") REFERENCES "recurring_expenses"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_parent_transaction_id_user_id_fkey" FOREIGN KEY ("parent_transaction_id", "user_id") REFERENCES "transactions"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budgets" ADD CONSTRAINT "budgets_category_id_user_id_fkey" FOREIGN KEY ("category_id", "user_id") REFERENCES "categories"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_category_id_user_id_fkey" FOREIGN KEY ("category_id", "user_id") REFERENCES "categories"("id", "user_id") ON DELETE NO ACTION ON UPDATE CASCADE;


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
