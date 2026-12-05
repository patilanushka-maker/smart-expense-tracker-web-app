# User Guide — Smart Expense Tracker Web App

> **Current Phase:** Phase 4 Step 6 — Backend APIs, Frontend Authentication & App Shell, Categories Management UI, Transactions Management UI, Monthly Budgets Management UI, Recurring Expenses Management UI, and Reports & Analytics UI are implemented. Dashboard overview UI is planned next. *(Note: Automated unit/integration tests and production builds pass; manual visual browser verification remains pending.)*

---

## 1. What Is the Smart Expense Tracker?

The **Smart Expense Tracker Web App** is a clean, easy-to-use personal finance dashboard that helps you answer three everyday questions:

1. **How much money came in and went out this month?**
2. **Which categories am I spending the most on?**
3. **Am I staying within my monthly budgets and keeping up with recurring bills?**

> **Note:** This app is designed for learning and personal budgeting with **synthetic/manual data** — you do not link real bank accounts. The default currency is **`INR`** (with multi-currency support across `INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`, `CAD`, `AUD`, and `JPY`).

---

## 2. Core Features

### 2.1 Account & Profile *(Implemented)*
- Register with your full name, email, password (minimum 8 characters with at least one letter and one number), and preferred base currency (defaults to `INR`).
- Sign in and sign out securely using `HttpOnly` cookie sessions with CSRF protection.

### 2.2 Categories *(Implemented)*
- New accounts start with an empty category list — **users create their own custom `EXPENSE` and `INCOME` categories** (built-in categories are not automatically seeded).
- **Create:** Click **+ New Category** on `/categories`, choose a name, type (`Expense` or `Income`), optional preset hex color, and optional icon label.
- **Filter:** Filter by `All`, `Expense`, or `Income`, and toggle **Show archived** to view archived categories.
- **Edit:** Update an active category's `name`, `color`, or `icon` label. Category `type` is read-only after creation to protect financial history.
- **Delete vs. Archive:** Clicking **Delete** opens a confirmation dialog. Unused categories are permanently deleted, while categories referenced by any transaction, budget, or recurring expense are **archived** instead so your historical financial records remain intact.
- **Restore:** Enable **Show archived** and click **Restore** on an archived category to make it active again.

### 2.3 Transactions Management *(Implemented)*
- **Transaction List (`/transactions`):** Displays calendar dates (formatted safely without timezone shifts), descriptions (with fallback if blank), distinct `INCOME` / `EXPENSE` badges, `REFUND` and `ADJUSTMENT` kind pills, category badges (with validated hex color dot, `(Archived)` indicator for archived categories, or `Uncategorized`), optional payment method and notes, and exact decimal-string monetary amounts with currency (plus `≈ convertedAmount baseCurrency` for converted foreign entries or an `Unconverted` badge when no exchange rate is recorded).
- **Filters & Sorting:** Filter by Type (`All`, `Expense`, `Income`), Kind (`All kinds`, `Standard`, `Refund`, `Adjustment`), Category (including archived categories for historical lookup), inclusive calendar date range (`From date` / `To date`, blocking inverted ranges), and date sort order (`Newest first` / `Oldest first`), plus **Reset filters**.
- **Pagination:** Supports `10`, `20`, or `50` items per page with `Previous` / `Next` navigation and total counts. Changing filters resets to page `1`. Creating a new transaction also resets pagination to page `1` (so the new entry appears immediately under newest-first sorting) while keeping all active filters and sort order intact. Deleting the last remaining item on page `2+` steps back cleanly to the previous page.
- **Create & Edit:** Click **+ Add Transaction** to create a `STANDARD` (`> 0`) or signed `ADJUSTMENT` (`!= 0`) entry using exact decimal strings (never JavaScript floats), defaulting to your browser's local calendar date (`YYYY-MM-DD`). Active categories are filtered by selected type; when editing a transaction assigned to an archived category, that category stays selectable while unchanged. For cross-currency transactions, entering an exchange rate is optional (leaving it blank saves unconverted without inventing a rate; the backend computes `convertedAmount` in `Prisma.Decimal` when a rate is supplied). Edits send only modified fields, preserving untouched optional fields, existing FX rates, `kind`, `parentTransactionId`, and `recurringExpenseId`.
- **Refunds:** Every `STANDARD EXPENSE` entry offers a **Refund** action opening a dedicated Refund modal. Enter a positive decimal refund amount (converted safely as a negative decimal string without floating-point math). The backend enforces cumulative refund limits atomically. For cross-currency parents with an explicit exchange rate, the parent's rate and rate date are preserved so the backend calculates the converted refund consistently; for cross-currency parents without a stored rate, no rate is invented and the refund is validated and saved unconverted in the parent's `originalCurrency` (not reducing `baseCurrency` budgets/reports until FX is added). Across different original currencies, refunds require compatible converted amounts in a shared `baseCurrency`.
- **Delete:** Clicking **Delete** opens a destructive confirmation dialog. Expenses with linked child refunds or adjustments cannot be deleted (`409 Conflict`) until those linked records are removed first.
- **UI States:** Provides initial loading spinner, non-blocking refresh indicator, distinct empty vs. filtered no-results states, dismissible success messages, and error banners with **Retry** (preserving already-loaded transactions if a refresh fails).

### 2.4 Monthly Budgets Management *(Implemented)*
- **Monthly Budgets Only (`/budgets`):** The application supports **monthly budgets** (not standalone annual budgets) across the supported calendar range **January 2000 through December 2100**.
- **Month/Year Navigation & Scope Filtering:** Opens on your browser's local current month and year. Use **← Prev** / **Next →** to step across months (including December ↔ January year rollovers; navigation disables cleanly at January 2000 and December 2100 without creating invalid dates), pick any supported **Month** and **Year** directly, or click **Current month** to jump back. Filter the listing by scope: **All**, **Overall**, or **Category**.
- **Overall & Category Budget Cards:** Displays **Overall Monthly Budget** cards and **Category Budgets** cards in responsive sections. Each card shows the scope badge, category name (with safe hex color dot and an `Archived` badge if the linked category was archived), month/year, currency, exact backend-computed **Spent**, **Limit**, and **Remaining** amounts (never using JavaScript floating-point arithmetic for money), alert threshold, eligible expense transaction count, unmodified backend **percentage used** (including values above `100%` or negative values after refunds/adjustments), and a visual progress bar clamped to `0–100%`.
- **Budget Status Priority:** Status badges follow the backend summary flags in strict priority order:
  1. **Exceeded** (`spent > limit`)
  2. **Alert threshold reached** (`spent * 100 >= limit * alertThresholdPercent`)
  3. **On track**
- **Multi-Currency & Excluded Unconverted Transactions:** Budgets never invent exchange rates or mix incompatible currencies. If a foreign-currency expense has no exchange rate into the budget's currency, the backend excludes it from totals and the card displays a clear notice showing how many unconverted foreign-currency expenses were excluded.
- **Create, Edit & Delete Budgets:**
  - **Create:** Click **+ Create Budget** to create a Category or Overall monthly budget. Defaults to the currently selected month/year, your account's base currency, and an `80%` alert threshold (`1–100%`). Enter a positive decimal budget limit (up to 12 integer digits and 2 decimal places). Creating a budget for a different month automatically navigates to that month (and resets a conflicting scope filter if needed). Duplicate overall or category budgets for the same month and year are rejected with a clear `409 Conflict` message.
  - **Edit:** Click **Edit** on any card to update limit, month, year, currency, scope, expense category, or alert threshold. Only modified fields are sent. Switching a Category budget to Overall sends `categoryId: null`; editing an existing Overall budget preserves `categoryId: null`.
  - **Archived Category Behavior:** Archived expense categories are never offered for new budget assignments. When editing an existing budget whose category is archived, that category remains selected (labeled `(Archived)`) so you can update other fields without losing it, or you can switch to an active expense category or an Overall budget.
  - **Delete:** Click **Delete** to open a destructive confirmation dialog. Deleting a budget removes only the budget record and leaves your transactions and categories untouched.
- **UI States:** Provides an initial loading spinner, non-blocking `"Updating..."` refresh indicator, distinct empty states (no budgets for the selected month with a Create CTA vs. no budgets matching the active scope filter with **Show all scopes**), dismissible success messages, and error banners with **Retry** (preserving already-loaded budget cards if a refresh fails).

### 2.5 Recurring Expenses Management *(Implemented)*
- **Navigation (`/recurring`):** Open **Recurring Expenses** from the main sidebar to view and manage repeating bills and subscriptions.
- **Recurring Expense Cards:** Displays each schedule's title, optional description, **Active / Inactive** status badge, frequency (`Daily`, `Weekly`, `Monthly`, or `Yearly`), exact decimal-string amount and currency (never using JavaScript floating-point math), expense category badge (with safe hex color dot and an `Archived` indicator if the category was archived, or `Uncategorized`), **Start date**, **Next due date**, and **End date** (or `No end date`), formatted cleanly without timezone shifts.
- **Status & Frequency Filtering:** Filter the list by status (**All**, **Active**, **Inactive**) and frequency (**All frequencies**, **Daily**, **Weekly**, **Monthly**, **Yearly**), with a **Reset filters** button whenever filters are active. Active filters are preserved after creating, editing, toggling status, or deleting items.
- **Create & Edit:** Click **+ Add Recurring Expense** (or **Edit** on any card) to manage all schedule fields:
  - **Supported frequencies:** `DAILY`, `WEEKLY`, `MONTHLY` (default on create), and `YEARLY`.
  - **Currency & exact amount:** Defaults to your account's base currency (`INR` fallback) and accepts exact positive decimal strings (up to 12 integer digits and 2 decimal places).
  - **Dates:** Defaults **Start date** to your browser's local calendar date (`YYYY-MM-DD`). Leaving **Next due date** blank on creation defaults it to **Start date** on the backend; **End date** and **Description** are optional. Both `nextDueDate >= startDate` and `endDate >= startDate` are enforced.
  - **Category & archived-category behavior:** Only active `EXPENSE` categories are offered for new assignments (`INCOME` and archived categories are excluded). When editing an existing recurring expense linked to an archived category, that category remains selected (labeled `(Archived)`) unless you switch to an active expense category or `Uncategorized`.
  - **Partial updates:** Edits send only modified fields; clearing `description`, `endDate`, or `category` sends explicit `null`.
- **Activate / Deactivate:** Click **Deactivate** or **Activate** directly on any card (or toggle **Active recurring expense** inside the Edit modal) to update its active status immediately.
- **Delete vs. Deactivate Behavior:** Clicking **Delete** opens a confirmation dialog explaining how history is protected:
  - **Unused recurring expenses** (no linked transactions) are physically deleted (`deleted`).
  - **Recurring expenses linked to transactions** are **deactivated** (`isActive = false`, `deactivated`) instead of deleted, and all existing linked transactions remain completely preserved.
  - The post-action status banner reports the exact backend action (`deleted` vs. `deactivated`).
- **UI States:** Provides an initial loading spinner, non-blocking `"Updating..."` refresh indicator, distinct first-use vs. filtered empty states, dismissible status banners, and error banners with **Retry** (preserving already-loaded cards if a refresh fails).
- **Current Limitations:** Recurring Expenses manages scheduled bill records manually and does **not** include automatic transaction generation, automatic payments, reminders, notifications, bank integration, or unsupported search/pagination filters.

### 2.6 Reports & Analytics *(Implemented)*
- **Navigation (`/reports`):** Open **Reports** from the main sidebar to inspect monthly summaries, category breakdowns, and 12-month cashflow trends.
- **Browser-Local Month/Year Navigation & Currency Selection:**
  - Opens on your browser's local current month and year (never using UTC `toISOString()` shifts) and defaults the currency selector to your account's `baseCurrency` (`INR` fallback) across the 9 supported currencies (`INR`, `USD`, `EUR`, `GBP`, `AED`, `SGD`, `CAD`, `AUD`, `JPY`).
  - Use **← Prev** / **Next →** to navigate across months (handling December ↔ January year rollovers cleanly and disabling at the supported `January 2000` / `December 2100` boundaries), pick any **Month** or **Year (`2000–2100`)** directly, or click **Current month** to reset to today's local month.
  - Sends explicit Gregorian calendar date ranges (`startDate` and `endDate`, leap-year accurate) to `/api/reports/summary` and `/api/reports/by-category`, and sends the selected `year` to `/api/reports/monthly-trend`.
- **Monthly Summary Cards:** Displays backend-computed **Total Income**, **Total Expenses**, **Net Cashflow** (styled in red when negative), and **Savings Rate** (`—` when period income is zero or negative), alongside eligible/income/expense transaction counts. All financial totals use exact backend decimal strings with zero JavaScript floating-point math.
- **Category Breakdown (`Expenses` / `Income` Switching):** Toggle between **Expenses** and **Income** breakdowns while preserving your selected month, year, and currency. Displays the backend grand total and transaction count, ranked categories with safe validated hex color dots, `Archived` badges for archived categories, an explicit `Uncategorized` bucket for null-category transactions, exact backend amounts and percentages (`—` when `null`), and horizontal proportional bars clamped visually to `0–100%` without modifying the displayed backend percentages.
- **Monthly Income vs. Expense Trend (Chart & Accessible Table):** Displays backend annual totals alongside a responsive, dependency-free 12-month SVG grouped bar chart (`role="img"`, descriptive `aria-label`, and `<title>`) comparing Income vs. Expenses and highlighting the selected month. Negative monthly net values clamp safely to baseline (`0`) height in the SVG chart while preserving their exact negative sign in the companion 12-month breakdown table (`Month`, `Income`, `Expenses`, `Net Cashflow`, `Transactions`, `Excluded`).
- **Excluded Unconverted Foreign-Currency Transactions:** Reports never invent missing exchange rates or combine incompatible currencies. Whenever foreign-currency transactions lack a usable conversion into the selected report currency, clear amber notices list each excluded currency along with its original counts and totals across the summary, category, and trend sections.
- **Loading, Empty, Error & Refresh Behavior:** Fetches all three read-only report endpoints in parallel with `AbortController` + monotonic request IDs to prevent stale responses from overwriting newer selections. Provides an initial loading spinner, non-blocking `"Updating..."` indicator during refreshes, clear empty states when no eligible data exists, initial error banner with **Retry**, and a refresh error banner with **Retry** that preserves previously loaded reports.
- **Current Limitations:** Reports are strictly read-only reflections of recorded transactions — they do **not** invent missing exchange rates, generate forecasts or AI recommendations, export CSV/PDF files, or connect to live bank accounts.

---

## 3. Local Setup Overview

1. Configure `src/backend/.env` from `.env.example` with your local PostgreSQL connection string (`DATABASE_URL`) and a strong random `JWT_SECRET` (at least 32 characters).
2. Install backend and frontend dependencies separately:
   - `npm --prefix src/backend install`
   - `npm --prefix src/frontend install`
3. Ensure PostgreSQL is running and Prisma migrations are applied (`npx prisma migrate status` inside `src/backend`).
4. Start the backend (`npm run backend:dev`) and frontend (`npm run frontend:dev`), then open **`http://localhost:5173`** in your browser.

---

## 4. Manual Browser Verification Checklist — Recurring Expenses *(Pending)*

Automated Node unit, static-render, and live Express/PostgreSQL integration tests pass; the following live browser checks remain for manual verification in Chrome at **`http://localhost:5173`**:

- [ ] Open `/recurring` from the sidebar and verify initial loading, header, filters, and card layout.
- [ ] Create a new recurring expense (testing defaults, optional blank next due date, exact decimal amount, and category selection) and edit an existing item (including clearing optional fields and verifying archived-category preservation if applicable).
- [ ] Filter by status (`All`, `Active`, `Inactive`) and frequency (`Daily`, `Weekly`, `Monthly`, `Yearly`), then verify **Reset filters** restores the full list.
- [ ] Activate and deactivate a recurring expense directly from its card and verify the status badge and filters update cleanly.
- [ ] Delete an unused recurring expense and confirm the banner reports permanent deletion and removes the card.
- [ ] Delete a recurring expense that is linked to an existing transaction and confirm the banner reports deactivation (not deletion), the item becomes `Inactive`, and the linked transaction remains intact on `/transactions`.
- [ ] Verify modal keyboard behavior (`Escape` to cancel, `Tab` / `Shift+Tab` focus trap cycling, focus restoration on close, body-scroll lock) and responsive card layout across mobile, tablet, and desktop viewports.

### Manual Browser Verification Checklist — Reports & Analytics *(Pending)*

- [ ] Open `/reports` from the sidebar and verify initial local month/year, user `baseCurrency` default, and parallel loading of summary cards, category breakdown, and 12-month trend.
- [ ] Navigate months with **← Prev** / **Next →** (including year rollover), direct Month/Year selectors, and **Current month** reset, confirming the selected month stays highlighted in both the SVG chart and breakdown table.
- [ ] Switch between **Expenses** and **Income** category breakdowns and change the report **Currency**, verifying archived categories, `Uncategorized`, negative net cashflow styling, and excluded foreign-currency notices render cleanly.
- [ ] Inspect responsive layout and SVG chart readability across mobile, tablet, and desktop viewports.
