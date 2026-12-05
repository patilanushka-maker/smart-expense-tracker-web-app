# Security Architecture & Guidelines — Smart Expense Tracker Web App

> **Core Principle:** Even though this project uses **synthetic financial data only**, it follows real-world full-stack security best practices from day one.

---

## 1. Synthetic Data & Scope Safeguards

- **No Real Bank Connections:** The app will never integrate with live banking APIs, card processors, or real financial accounts.
- **Synthetic Data Only:** All seed datasets in `data/` and test fixtures in `tests/` must contain fictional names, emails, and amounts.

---

## 2. Secrets & Environment Management

- All secrets (`DATABASE_URL`, `JWT_SECRET`) are loaded from environment variables (`.env`) and **never hardcoded** in source code.
- `.env` and all `.env.*` variants (except `.env.example`) plus private keys (`*.pem`, `*.key`, `*.crt`) are explicitly ignored in `.gitignore`.
- `.env.example` contains placeholder values only so developers know which variables are required without exposing credentials.

---

## 3. Authentication, Cookies & CSRF Security (Implemented in Phase 3)

- **Password Hashing (`bcrypt` — `src/backend/src/utils/auth.js`):**
  - User passwords are never stored in plain text, returned in API responses, or logged.
  - Passwords are salted and hashed with `bcrypt` using `BCRYPT_SALT_ROUNDS` (enforced minimum `10`), require at least 8 characters (including at least one letter and one number), and are capped at **72 UTF-8 bytes** (`Buffer.byteLength(password, 'utf8') <= 72`) so multibyte UTF-8 characters can never silently exceed bcrypt's 72-byte input limit.
  - Prisma queries use an explicit `SAFE_USER_SELECT` allowlist so `passwordHash` is never serialized into API payloads.
- **JWT in Secure HTTP-only Cookies (`access_token`):**
  - `JWT_SECRET` is validated on startup/signing (`env.getJwtSecret()`): rejects missing values, known placeholders, and secrets shorter than 32 characters.
  - Tokens are signed with `HS256` (`sub: user.id`) and expire according to `JWT_EXPIRES_IN` (default `7d`).
  - The signed JWT is persisted **only in the `access_token` `HttpOnly` cookie** and is never returned in JSON response bodies.
  - **Never store authentication tokens in `localStorage` or `sessionStorage`.**
  - **Cookie Attributes:**
    - `HttpOnly: true` — blocks JavaScript access via `document.cookie`.
    - `SameSite` — configured via `COOKIE_SAME_SITE` (default `lax`; supports `lax`, `strict`, `none`).
    - `Secure: true` — automatically enabled when `NODE_ENV=production` or `COOKIE_SAME_SITE=none`.
    - `Path: /` — consistent across set and clear operations.
  - Protected routes use reusable `requireAuth` middleware (`src/backend/src/middleware/auth.js`), which reads the JWT strictly from `req.cookies.access_token`, verifies signature, finite `exp` claim, and user existence in PostgreSQL, and attaches the safe user record to `req.user`.
  - **Logout Behavior (Stateless Cookie Clearing):** `POST /api/auth/logout` clears the browser's `access_token` cookie on the server using matching cookie attributes (`HttpOnly`, `Secure`, `SameSite`, `Path=/`). Because Phase 3 Step 1 uses stateless JWTs without a server-side token blacklist or session table, logout clears the client cookie only and does **not** revoke an already-copied token before its finite `exp` expiration. Server-side revocation (e.g., short-lived access tokens + revocable refresh sessions) is noted as a future hardening enhancement.
- **CSRF Protection for State-Changing Requests (`src/backend/src/middleware/csrf.js`):**
  - Enforced across all `POST`, `PUT`, `PATCH`, and `DELETE` requests under `/api` (safe `GET` endpoints like `GET /api/auth/csrf-token` are exempt so tokens can be issued cleanly).
  - Implements the double-submit cookie pattern: `GET /api/auth/csrf-token` issues a 256-bit cryptographically random token in the `csrf_token` cookie (`HttpOnly: false` so same-origin frontend JavaScript can read it, `SameSite`, `Secure` in production, `Path: /`) and response body; callers echo it in the `X-CSRF-Token` header, which is verified after checking non-empty string types and equal byte lengths using constant-time `crypto.timingSafeEqual`.
  - Browser `Origin` headers (or `Referer` origin when `Origin` is absent) are parsed and verified strictly against `CLIENT_URL`; untrusted or malformed origins (including `Origin: null`) are rejected with `403 Forbidden`.
- **Safe Login Errors:** Login failures return a generic `"Invalid email or password"` (`401 Unauthorized`) message so attackers cannot enumerate registered emails.

---

## 4. Authorization & Data Isolation

- Every database query for categories, transactions, budgets, recurring expenses, and reports **always filters by `userId = req.user.id`**.
- Users can only view, edit, or delete records they own (preventing Insecure Direct Object Reference / IDOR vulnerabilities).

---

## 5. Input Validation & Injection Prevention

- **Zod Schema Validation:** All incoming request bodies, query parameters, and route IDs are validated strictly using **Zod** before reaching controllers/services.
  - Rejects unexpected fields, negative/zero transaction amounts, invalid dates, and malformed UUIDs/emails.
- **SQL Injection Prevention (Prisma ORM):** Prisma uses parameterized queries automatically, preventing raw SQL injection attacks.
- **XSS Protection:** React escapes rendered text by default; avoid `dangerouslySetInnerHTML`.

---

## 6. API & Transport Hardening (Implemented & Planned)

- **CORS Policy (Implemented):** `src/backend/src/app.js` restricts browser origins strictly to `CLIENT_URL` with `credentials: true` and explicit allowed methods/headers (`Content-Type`, `X-CSRF-Token`). Wildcard `*` is never used.
- **Security Headers & Body Limits (Implemented):** Disables `x-powered-by`, sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Referrer-Policy: no-referrer`, and limits JSON payloads to `100kb`.
- **Sanitized Error Responses (Implemented):** Centralized `errorHandler` (`src/backend/src/middleware/errorHandler.js`) returns consistent JSON payloads and hides stack traces, Prisma query details, and internal credentials.
- **Rate Limiting (Planned Before Production):** Request rate limiting on `/api/auth/login` and `/api/auth/register` will be added in a subsequent hardening pass before deployment.
