# Smart Expense Tracker — Technical Documentation

This folder is the single source of truth for all technical documentation of the **Smart Expense Tracker Web App**. Every architectural decision, setup report, database schema, API specification, security guideline, and execution log is maintained here as development progresses.

## Phase 1 Technical Documentation

| Document | Purpose |
| :--- | :--- |
| [PHASE1_SETUP.md](./PHASE1_SETUP.md) | Workspace inspection results, installed tool audit, folder explanation, and Phase 1 checklist. |
| [ARCHITECTURE.md](./ARCHITECTURE.md) | High-level 3-tier system architecture, tech stack, request lifecycle, and module boundaries. |
| [DATABASE_DESIGN.md](./DATABASE_DESIGN.md) | Finalized Phase 2 PostgreSQL + Prisma schema, ER diagram, `DECIMAL` financial accuracy rules (`INR` default), multi-currency/refund design, and user isolation. |
| [API_DOCUMENTATION.md](./API_DOCUMENTATION.md) | Implemented REST API endpoints, cookie JWT + CSRF convention, standard response shapes, and HTTP status codes. |
| [SECURITY.md](./SECURITY.md) | Security architecture, `bcrypt` + JWT design, Zod validation, `.env` safety, and synthetic-data policy. |
| [USER_GUIDE.md](./USER_GUIDE.md) | Beginner-friendly guide to implemented features, planned UI steps, and local setup. |

## Additional Technical Logs & Placeholders (Maintained Across Phases)

| Document | Purpose |
| :--- | :--- |
| [data-flow.md](./data-flow.md) | Detailed end-to-end data flows (to be expanded as features are built). |
| [modules.md](./modules.md) | Module-by-module implementation breakdown (to be expanded in Phase 2+). |
| [dataset.md](./dataset.md) | Synthetic financial dataset documentation (when seed data is created in `data/`). |
| [model-and-learning.md](./model-and-learning.md) | Reserved if analytics/ML features are introduced in a later phase. |
| [execution-log.md](./execution-log.md) | Chronological record of each phase implemented and its verification checks. |

## Current Status

- **Phase 1 (Workspace Inspection, Folder Structure & Documentation):** Complete and approved.
- **Phase 2 (Database Design, PostgreSQL & Prisma Migrations):** Complete and approved (`2` migrations applied).
- **Phase 3 (Backend REST APIs — Auth, Categories, Transactions, Budgets, Recurring Expenses, Reports):** Complete and approved (`55 / 55` tests passing).
- **Phase 4 Step 1 (Frontend Foundation — React 19, Vite, Tailwind CSS v4, Cookie/CSRF Auth & App Shell):** Complete and approved.
- **Phase 4 Step 2 (Frontend Categories Management):** Complete and approved (`CategoriesPage`, `CategoryFormModal`, `ConfirmDialog`, `categoryService`).
- **Phase 4 Step 3 (Frontend Transactions Management):** Complete and approved (`TransactionsPage`, `TransactionFormModal`, `RefundModal`, `transactionService`).
- **Phase 4 Step 4 (Frontend Monthly Budgets Management):** Complete and approved (`BudgetsPage`, `BudgetFormModal`, `budgetService`).
- **Phase 4 Step 5 (Frontend Recurring Expenses Management):** Complete and approved (`RecurringPage`, `RecurringExpenseFormModal`, `recurringExpenseService`).
- **Phase 4 Step 6 (Frontend Reports & Analytics):** Complete (`ReportsPage`, `ReportCharts`, `reportService`; `84 / 84` frontend tests passing, `3 / 3` live integration tests passing; dependency-free SVG/Tailwind charts; manual browser visual verification pending). Dashboard overview UI planned next.
