# Smart Expense Tracker Web App

Smart Expense Tracker Web App is a full-stack personal finance management application built with React, Node.js, Express, Prisma, and PostgreSQL. It enables individuals to record income and expenses, organize custom categories, set monthly spending limits, manage recurring bills, and inspect monthly and annual cashflow reports in a single authenticated workspace.

This project is designed for personal budgeting and portfolio demonstration using manually managed or synthetic financial data. It does not connect to live bank accounts or external financial institutions.

## Project Status

- **Backend REST API (Complete):** Authentication, Categories, Transactions (with refunds, adjustments, and multi-currency FX handling), Monthly Budgets, Recurring Expenses, and Reports & Analytics APIs are implemented and backed by PostgreSQL migrations and automated tests.
- **Frontend Application (Core Modules Complete):** Authentication flows, responsive application shell, Dashboard landing shell, Categories, Transactions, Monthly Budgets, Recurring Expenses, and Reports & Analytics pages are implemented and verified.
- **Planned Next Milestone:** Full financial Dashboard KPI overview page aggregating live summary widgets on `/dashboard`.

---

## Key Features

### For Users and Stakeholders

- **Authenticated Personal Workspace:** Account registration, sign-in, and sign-out with user-scoped data isolation and configurable base currency (default `INR`, supporting `INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`, `CAD`, `AUD`, and `JPY`).
- **Transactions Management (`/transactions`):** Create, filter, sort, paginate, edit, and delete `INCOME` and `EXPENSE` entries across `STANDARD`, `REFUND`, and signed `ADJUSTMENT` kinds. Supports linked partial or full refunds, explicit optional FX conversion rates, and calendar-date range filtering.
- **Custom Categories (`/categories`):** Create and edit color-coded income and expense categories. Unused categories can be permanently deleted, while categories linked to financial records are safely archived and can be restored without altering historical data.
- **Monthly Budgets (`/budgets`):** Define monthly overall spending limits and category-specific limits with customizable alert thresholds (default 80%). Live backend summaries track spent amounts, remaining balance, percentage used, and status (`On track`, `Alert`, or `Exceeded`).
- **Recurring Expenses (`/recurring`):** Track `DAILY`, `WEEKLY`, `MONTHLY`, and `YEARLY` bills and subscriptions with start date, next due date, optional end date, and active/inactive scheduling. Linked recurring items are safely deactivated instead of deleted to protect transaction history.
- **Reports & Analytics (`/reports`):** View monthly income, expenses, net cashflow, and savings rate; switch between Expense and Income category breakdowns (including archived and uncategorized buckets); and review a 12-month grouped income vs. expense SVG bar chart paired with an accessible tabular breakdown.

---

## Screenshots

All application screenshots are stored in the [`images/`](./images/) folder and rendered directly below.

### Dashboard Workspace
![Dashboard Workspace](./images/dashboard.jpg)

### Transactions Ledger
![Transactions Ledger](./images/transactions.jpg)

### Categories Management
![Categories Management](./images/categories.jpg)

### Recurring Expenses
![Recurring Expenses](./images/recurring-expenses.jpg)

### Reports & Analytics: Monthly Summary and Category Breakdown
![Reports Summary and Category Breakdown](./images/reports-summary.jpg)

### Reports & Analytics: Monthly Income vs. Expense Trend
![Monthly Income vs. Expense Trend](./images/reports-monthly-trend.jpg)

---

## Architecture and Technology Stack

The application follows a clean three-tier architecture:

```text
React + Vite SPA (Frontend)
        |
        | HTTP/JSON with HttpOnly Cookies + CSRF Header
        v
Node.js + Express REST API (Zod Validation + Service Layer + Prisma ORM)
        |
        | Parameterized SQL Queries + Relational Constraints
        v
PostgreSQL Database (DECIMAL Money Storage + DATE Calendar Columns)
```

| Layer | Technology | Role |
| :--- | :--- | :--- |
| Frontend UI | React 19, Vite 6, React Router 7 | Component-based single-page application and client routing |
| Styling | Tailwind CSS 4 | Responsive utility-first styling across desktop, tablet, and mobile |
| Visualizations | Dependency-free SVG + Tailwind CSS | Accessible 12-month trend bar charts, category share bars, and tables |
| Backend API | Node.js (18.18+), Express 5 | Layered REST API (routes, validators, controllers, services, middleware) |
| Validation | Zod 3 | Strict request body, parameter, and query schema allowlisting |
| Database & ORM | PostgreSQL, Prisma 6 | Relational schema, SQL migrations, type-safe queries, exact Decimal math |
| Security | bcrypt, jsonwebtoken, cookie-parser, cors | Password hashing, HttpOnly JWT sessions, double-submit CSRF protection |

---

## Security and Financial Integrity

- **Cookie-Based Session Security:** JWT session tokens are issued exclusively in `HttpOnly` cookies (`SameSite=Lax` by default, `Secure` in production) and are never stored in `localStorage` or `sessionStorage`.
- **CSRF Protection:** All state-changing requests (`POST`, `PATCH`, `PUT`, `DELETE`) enforce double-submit CSRF cookie/header matching alongside trusted `Origin`/`Referer` checks.
- **Strict Tenant Isolation:** Every read and write operation derives ownership strictly from the authenticated session token on the server; client-supplied `userId` fields are rejected.
- **Exact Financial Precision:** Monetary values are stored in PostgreSQL `DECIMAL` columns and calculated on the backend using `Prisma.Decimal` rather than JavaScript floating-point math.
- **Transparent Multi-Currency Handling:** The application never invents missing exchange rates. Unconverted foreign-currency transactions are excluded from target-currency totals and explicitly reported to the user by original currency.
- **Concurrency and Data Integrity:** Database `CHECK` constraints, case-insensitive functional unique indexes on categories, and PostgreSQL row-level locking (`SELECT ... FOR UPDATE`) prevent duplicate records and cumulative over-refunding under concurrent requests.

---

## Project Structure

```text
Smart Expense Tracker Web App/
|-- docs/                    # Architecture, API, database, security, user guide, and logs
|-- images/                  # Application screenshots linked in README.md
|-- src/
|   |-- backend/             # Node.js + Express + Prisma REST API
|   |   |-- prisma/          # Prisma schema and PostgreSQL SQL migrations
|   |   |-- src/             # Config, middleware, routes, controllers, services, validators, utils
|   |   |-- .env.example     # Backend environment template (no real secrets)
|   |   `-- package.json     # Backend dependencies and scripts
|   `-- frontend/            # React + Vite + Tailwind CSS v4 frontend
|       |-- src/             # Components, context, hooks, layouts, pages, services, styles, utils
|       |-- .env.example     # Frontend environment template
|       |-- index.html       # SPA HTML entry point
|       |-- vite.config.js   # Vite dev/build configuration (pinned to localhost:5173)
|       `-- package.json     # Frontend dependencies and scripts
|-- tests/
|   |-- backend/             # 6 backend API test suites (55 tests)
|   |-- frontend/            # 17 frontend service, component, and page suites (90 tests)
|   `-- integration/         # 3 live Express + PostgreSQL integration suites
|-- .env.example             # Root environment template (no real secrets)
|-- .gitignore               # Git exclusion rules (.env, node_modules, dist, logs, IDE files)
|-- LICENSE                  # MIT License
|-- package.json             # Root helper scripts
`-- README.md                # Project documentation
```

---

## REST API Overview

All API endpoints are served under `/api` and return a consistent JSON response envelope. See [`docs/API_DOCUMENTATION.md`](./docs/API_DOCUMENTATION.md) for complete request/response schemas and status codes.

| Module | Base Path | Key Capabilities |
| :--- | :--- | :--- |
| Health | `/api/health` | Service status and live PostgreSQL connectivity check |
| Authentication | `/api/auth` | CSRF token issuance, register, login, logout, current user (`/me`) |
| Categories | `/api/categories` | List, create, read, update, delete/archive, and restore categories |
| Transactions | `/api/transactions` | Filtered/paginated ledger CRUD, linked refunds, signed adjustments, FX fields |
| Budgets | `/api/budgets` | Monthly category and overall budget CRUD with live Decimal spending summaries |
| Recurring Expenses | `/api/recurring-expenses` | Recurring bill CRUD with safe delete vs. deactivate behavior |
| Reports & Analytics | `/api/reports` | Read-only `/summary`, `/by-category`, and `/monthly-trend` endpoints |

---

## Getting Started (Local Setup)

### Prerequisites

- **Node.js:** v18.18 or newer (tested on Node.js 24)
- **npm:** v9 or newer
- **PostgreSQL:** v15 or newer (tested on PostgreSQL 17) running locally

### 1. Clone the Repository

```bash
git clone https://github.com/patilanushka-maker/smart-expense-tracker-web-app.git
cd smart-expense-tracker-web-app
```

### 2. Install Dependencies

```bash
npm --prefix src/backend install
npm --prefix src/frontend install
```

### 3. Configure Environment Variables

Copy the backend environment template and fill in your local PostgreSQL credentials and a strong random JWT secret (minimum 32 characters):

```bash
# Windows PowerShell
Copy-Item src/backend/.env.example src/backend/.env

# macOS / Linux
cp src/backend/.env.example src/backend/.env
```

Update `src/backend/.env` with your local values:

```env
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173
DEFAULT_CURRENCY=INR
DATABASE_URL="postgresql://<USER>:<PASSWORD>@localhost:5432/smart_expense_tracker?schema=public"
JWT_SECRET="replace_with_a_cryptographically_strong_random_string_32_plus_chars"
JWT_EXPIRES_IN="7d"
COOKIE_SAME_SITE="lax"
BCRYPT_SALT_ROUNDS=10
```

Optional frontend configuration (defaults to `http://localhost:5000/api` if omitted):

```bash
# Windows PowerShell
Copy-Item src/frontend/.env.example src/frontend/.env
```

Note: Real `.env` files are excluded by `.gitignore` and must never be committed to Git.

### 4. Create the Database and Run Migrations

Create a PostgreSQL database named `smart_expense_tracker`, then apply the Prisma migrations and generate the Prisma client:

```bash
cd src/backend
npx prisma migrate deploy
npx prisma generate
cd ../..
```

### 5. Run the Application Locally

Open two terminals from the project root:

```bash
# Terminal 1: Start the Backend API on http://localhost:5000
npm run backend:dev
```

```bash
# Terminal 2: Start the Frontend App on http://localhost:5173
npm run frontend:dev
```

Open **`http://localhost:5173`** in your browser. Always use `localhost:5173` (rather than `127.0.0.1:5173`) so browser `Origin` headers match the backend CORS and CSRF policy (`CLIENT_URL=http://localhost:5173`).

---

## Running Tests and Production Build

All automated suites run using Node's built-in test runner (`node:test`) with zero external test framework overhead:

```bash
# Backend API test suites (55 tests across 6 suites; requires local PostgreSQL)
npm run test:backend

# Frontend unit, component, and page test suites (90 tests across 17 suites)
node --test tests/frontend/*.test.mjs

# Live Express + PostgreSQL integration suites (3 suites)
node --test tests/integration/*.test.mjs

# Production frontend bundle build (Vite)
npm run frontend:build

# Prisma schema validation
npm run prisma:validate
```

---

## Documentation

Detailed engineering and user documentation is maintained in the [`docs/`](./docs/) directory:

- [Documentation Index](./docs/README.md)
- [System Architecture](./docs/ARCHITECTURE.md)
- [Database Design](./docs/DATABASE_DESIGN.md)
- [API Documentation](./docs/API_DOCUMENTATION.md)
- [Security Guidelines](./docs/SECURITY.md)
- [User Guide](./docs/USER_GUIDE.md)
- [Phase 1 Setup Report](./docs/PHASE1_SETUP.md)
- [Execution Log](./docs/execution-log.md)

---

## License

This project is licensed under the [MIT License](./LICENSE).
