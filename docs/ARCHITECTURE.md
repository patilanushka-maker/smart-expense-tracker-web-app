# System Architecture — Smart Expense Tracker Web App

> **Phase:** Phase 4 Step 6 — PostgreSQL + Prisma migrations applied, Phase 3 Backend APIs complete, Frontend Foundation, Categories, Transactions, Monthly Budgets, Recurring Expenses, and Reports & Analytics UIs implemented (Dashboard overview UI planned next)

---

## 1. Project Purpose (In Simple Terms)

The **Smart Expense Tracker Web App** helps everyday users understand and control their personal finances in one place. Instead of tracking spending in scattered notes or spreadsheets, a user can:

1. **Log income and expenses** (how much money came in and went out, when, and why).
2. **Group transactions into categories** (e.g., Groceries, Rent, Transport, Salary).
3. **Set monthly budgets** (category-specific or overall) and track live spending progress and alert thresholds.
4. **Track recurring expenses** (regular bills like rent or subscriptions).
5. **View visual spending reports** with charts showing where their money goes each month.

> **Important Scope Boundary:** The application runs exclusively on **synthetic financial data** entered by the user or seeded for testing. It never connects to live bank accounts.

---

## 2. High-Level 3-Tier Architecture

The project uses a classic, beginner-friendly **3-tier web architecture** separating the user interface, business logic, and data storage:

```mermaid
flowchart LR
    U["User Browser"] --> FE["Frontend\nReact + Vite + Tailwind CSS + SVG Charts"]
    FE -- "HTTP / JSON (REST API + HttpOnly JWT Cookie + CSRF Token)" --> BE["Backend API\nNode.js + Express + Zod + JWT/bcrypt"]
    BE -- "Prisma ORM (Parameterized SQL)" --> DB[("PostgreSQL Database")]
```

### How a Request Flows End-to-End

1. **User Action (Frontend):** A user submits a form (for example, adding a new expense) in the React interface.
2. **API Call (Frontend Services):** The frontend sends an HTTP JSON request with `credentials: "include"` so the browser automatically attaches the secure **`HttpOnly` JWT cookie**, along with a **CSRF token header** on state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`). Authentication tokens are **never** stored in `localStorage` or `sessionStorage`.
3. **Middleware Layer (Backend):** Express middleware verifies the JWT from the `HttpOnly` cookie (authentication), enforces CSRF protection on state-changing requests, and validates the request payload with **Zod** (rejecting malformed or missing data early).
4. **Controller & Service Layer (Backend):**
   - The **Controller** reads the HTTP request and formats the HTTP response.
   - The **Service** runs the business logic (e.g., verifying category ownership, calculating budget usage).
5. **Database Layer (Prisma + PostgreSQL):** **Prisma ORM** executes safe, type-checked SQL queries against **PostgreSQL** and returns structured records.
6. **UI Update (Frontend):** The React frontend receives the JSON response, updates application state, and refreshes tables, cards, and dependency-free SVG/Tailwind visualizations.

---

## 3. Technology Stack

| Layer | Technology | Role in This Project |
| :--- | :--- | :--- |
| **Frontend Framework** | React + Vite | Builds reusable UI components with fast hot-reload development |
| **Styling** | Tailwind CSS | Utility classes for clean, responsive layouts without bloated CSS files |
| **Data Visualization** | Dependency-free SVG + Tailwind | Renders accessible responsive monthly trend grouped bar charts, category share bars, and exact-string tables without external chart dependencies |
| **Backend Runtime & Server** | Node.js + Express | Handles HTTP routing, middleware, and REST API endpoints |
| **Database** | PostgreSQL | Stores relational records (users, categories, transactions, budgets, recurring bills) with strong integrity and exact `DECIMAL` monetary types |
| **ORM** | Prisma | Defines the PostgreSQL schema (`src/backend/prisma/schema.prisma`), generates the `PrismaClient`, manages migrations, and provides `Prisma.Decimal` for exact financial math |
| **Authentication** | JWT + bcrypt | Hashes user passwords (`bcrypt`) and stores signed JWTs in secure `HttpOnly` cookies (`SameSite`, `Secure` in production) with CSRF protection; tokens are never stored in `localStorage` or `sessionStorage` |
| **Validation** | Zod | Validates incoming request payloads against strict schemas before they reach business logic |

---

## 4. Backend Layered Architecture (`src/backend/src/`)

To keep the backend easy to read, test, and grow, code is separated by responsibility:

| Folder | Responsibility |
| :--- | :--- |
| `config/` | Reads and validates environment variables (`env.js`, masking DB passwords) and manages the singleton Prisma PostgreSQL client (`db.js`). |
| `middleware/` | Cross-cutting request handlers: cookie-based JWT authentication guard, CSRF protection for state-changing requests, Zod validation runner, centralized error handler. |
| `routes/` | Maps URL paths (e.g., `/api/transactions`) and HTTP verbs (`GET`, `POST`, `PATCH`, `DELETE`) to controllers. |
| `controllers/` | Parses request parameters/body, calls the appropriate service, and sends HTTP status codes + JSON responses. |
| `services/` | Core business logic (e.g., computing budget remaining, calculating monthly report totals) using Prisma. |
| `validators/` | Zod schemas defining exact allowed shapes, types, and constraints for incoming data. |
| `utils/` | Small reusable helpers (date formatting, custom API error classes, JWT/password utilities). |

---

## 5. Frontend Modular Architecture (`src/frontend/src/`)

| Folder | Responsibility |
| :--- | :--- |
| `pages/` | Full route-level views (Dashboard, Transactions, Categories, Budgets, Recurring, Reports, Login/Register). |
| `layouts/` | Shared page shells (sidebar navigation, top header, auth layout). |
| `components/` | Reusable UI building blocks (modals, confirmation dialogs, error/loading states, summary cards, and dependency-free SVG/Tailwind report charts). |
| `context/` | Lightweight global React state (such as current authenticated user session). |
| `hooks/` | Custom React hooks to share stateful UI or data-fetching logic cleanly across components. |
| `services/` | Centralized HTTP API client functions so components never hardcode raw `fetch` URLs. |
| `utils/` | Currency formatting, date helpers, and chart data transformation functions. |
| `styles/` | Tailwind CSS entry file and global styling tokens. |
| `assets/` | Local static graphics, icons, and logos imported by components. |

---

## 6. Key Architectural Decisions

| Decision | Why We Chose It |
| :--- | :--- |
| **Monorepo-style `src/backend` + `src/frontend`** | Keeps frontend and backend clearly isolated while living in one repository that is simple for beginners to navigate. |
| **Layered Express Backend (Routes -> Controllers -> Services)** | Prevents "spaghetti routes" by keeping HTTP handling separate from business logic and database calls. |
| **PostgreSQL + Prisma (`DECIMAL` + Multi-Currency)** | Financial records are naturally relational (users own categories, transactions, budgets, recurring bills). PostgreSQL enforces foreign keys and exact `DECIMAL(14,2)` money / `DECIMAL(18,8)` exchange-rate storage (default currency `INR`), while Prisma provides `Prisma.Decimal` so JavaScript floating-point math is never used for money. |
| **JWT via Secure HTTP-only Cookies + bcrypt** | Keeps tokens inaccessible to client-side JavaScript (mitigating XSS token theft), enforces `SameSite` and production `Secure` flags, pairs with CSRF protection for state-changing requests, and strictly avoids storing tokens in `localStorage` or `sessionStorage`. |
| **Zod for Validation** | Catches bad inputs (negative amounts, invalid dates, missing fields) at the API boundary with readable error messages. |
