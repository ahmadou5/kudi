# Kudi Admin Console (`apps/admin`) — Audit & Improvement Plan

> **Scope:** Full code audit of `apps/admin` and `apps/api/src/modules/admin/` to identify unfinished, mocked, disconnected, and insecure features, followed by a phased plan to fix and elevate the console to production quality.

---

## Executive Summary

The Admin Console already has a solid foundation—clean Next.js App Router layout, responsive sidebar, dark/light theme, `ConfirmActionModal`, real sweep health/drip ledger telemetry, working broadcast alerts, working maintenance mode, working identity provider switching (Dojah/Sumsub), and rich multi-chain configuration (`chains/page.tsx`).

However, a deep audit of the actual code uncovered **critical security holes**, **missing backend endpoints that silently 404**, **multiple UI buttons that only mutate local React state without calling any API**, and **hardcoded `localhost:4000` / mock values**.

---

## P0 — Critical Security & Authentication Fixes

| # | Issue | Location | Impact | Fix |
|---|---|---|---|---|
| **P0-1** | **Hardcoded `'admin123'` login backdoor** | [`apps/admin/src/app/api/auth/login/route.ts:51`](file:///home/ahmadou/metropolis/apps/admin/src/app/api/auth/login/route.ts#L51) | Anyone can log into the admin console with password `admin123`, even in production when `ADMIN_PASSWORD` is configured. | Remove `\|\| password === 'admin123'` completely. Require live API `/api/v1/auth/login` with `role === 'ADMIN'`, and gate any offline fallback strictly to explicit dev mode. |
| **P0-2** | **Unauthenticated `/api/admin/*` proxy injects `x-admin-key`** | [`apps/admin/src/app/api/admin/[...slug]/route.ts`](file:///home/ahmadou/metropolis/apps/admin/src/app/api/admin/%5B...slug%5D/route.ts) & [`apps/admin/src/middleware.ts`](file:///home/ahmadou/metropolis/apps/admin/src/middleware.ts) | `middleware.ts` only checks that the `kudi_admin_session` cookie *exists* (any arbitrary string passes), and the catch-all proxy unconditionally attaches `x-admin-key`, granting full admin/fund-mutation access without verifying the session JWT. | Verify the `httpOnly` `kudi_admin_session` cookie inside `[...slug]/route.ts` (and forward it as `Authorization: Bearer <token>` from server cookies rather than reading `document.cookie` in client code). Return `401 JSON` on `/api/admin/*` when unauthenticated instead of redirecting to `/login`. |
| **P0-3** | **Client code tries to read `httpOnly` cookie** | [`apps/admin/src/lib/admin-data.ts:3-9`](file:///home/ahmadou/metropolis/apps/admin/src/lib/admin-data.ts#L3-L9), [`notifications/page.tsx:12-18`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/notifications/page.tsx#L12-L18) | `SESSION_COOKIE` is `httpOnly: true`, so `document.cookie` always returns `null` and `Authorization` is never sent. | Remove client-side cookie parsing; read the `httpOnly` session cookie server-side inside `/api/admin/[...slug]/route.ts` and forward it to Fastify. |

---

## P1 — Broken, Disconnected & Fake Features (Must Fix)

### 1. KYC Compliance Desk (`/kyc`) & User KYC Controls (`/users/[id]`)
- **Missing `GET /api/v1/admin/kyc` endpoint:** [`loadKycQueue()`](file:///home/ahmadou/metropolis/apps/admin/src/lib/admin-data.ts#L909-L911) calls `/api/admin/kyc`, which does **not exist** in [`admin.routes.ts`](file:///home/ahmadou/metropolis/apps/api/src/modules/admin/admin.routes.ts), so the queue always 404s and renders empty.
- **Fake Approve / Reject buttons:** [`kyc/page.tsx:29-35`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/kyc/page.tsx#L29-L35) only updates local React state (`setQueue(...)`) and displays `"Audit log recorded"` with **zero API call**.
- **Fake Tier 1 / Tier 2 buttons on User Detail:** [`users/[id]/page.tsx:44-49`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/users/%5Bid%5D/page.tsx#L44-L49) (`handleUpdateKyc`) only mutates local state—refreshing reverts everything.
- **Fix:**
  - Add `GET /api/v1/admin/kyc` (list KYC submissions with user details, status, tier, provider metadata) and `POST /api/v1/admin/kyc/:userId/decision` (persist `VERIFIED`/`REJECTED`, tier, rejection reason, and write an `AdminAuditLog` entry).
  - Wire both `/kyc` and `/users/[id]` to the real endpoints with loading states, error banners, and a rejection reason prompt.

### 2. Rate Engine Page (`/rates`) & Dashboard Rate Card (`/dashboard`)
- **Missing `GET /api/v1/admin/rates` endpoint:** [`loadRateEngineState()`](file:///home/ahmadou/metropolis/apps/admin/src/lib/admin-data.ts#L917-L927) calls `/api/admin/rates`, which does **not exist** in `admin.routes.ts` (backend only exposes `/api/v1/rates/current`), so `/rates` always shows `₦0` and `Polled: Never`.
- **Fake "Update Spread Buffer" button:** [`rates/page.tsx:170-180`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/rates/page.tsx#L170-L180) only sets a local toast—no API call, no persistence.
- **No way to clear/revert a manual rate override** back to live oracle polling, and no rate history / feed health visibility.
- **Hardcoded fake oracle stats:** `"Volume weighted: $2.4M 24h"`, `"$1.8M 24h"`, `"100% Uptime"`, and `SPREAD: 0.9%` on `/dashboard`.
- **Fix:**
  - Add `GET /api/v1/admin/rates` (returning current rate, spread, override state/expiry, latest `RateFeedLog` rows, and source health) + `POST /api/v1/admin/rates/spread` + `DELETE /api/v1/admin/rate-override` (revert to live).
  - Replace fake stats with real `RateFeedLog` data and add a 24h rate history chart.

### 3. Compliance CSV Export (Broken in Production & Unauthenticated)
- **Hardcoded `localhost:4000`:** Three places call `window.open('http://localhost:4000/api/v1/admin/reconciliation/export-csv', '_blank')`:
  - [`topbar.tsx:119-121`](file:///home/ahmadou/metropolis/apps/admin/src/components/layout/topbar.tsx#L119-L121)
  - [`transactions/page.tsx:53-55`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/transactions/page.tsx#L53-L55)
  - [`wallet/page.tsx:44-46`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/wallet/page.tsx#L44-L46)
- **Proxy breaks non-JSON responses:** [`api/admin/[...slug]/route.ts:37`](file:///home/ahmadou/metropolis/apps/admin/src/app/api/admin/%5B...slug%5D/route.ts#L37) calls `res.json()` unconditionally, which corrupts `text/csv` downloads.
- **Fix:** Support pass-through streaming for `text/csv` (preserving `Content-Type` and `Content-Disposition`) in `/api/admin/[...slug]/route.ts`, and point all three Export buttons to `/api/admin/reconciliation/export-csv`.

### 4. Fake Settings Controls (`/settings`)
- **Fake "Update CBN Tier 2 Compliance Limits":** [`settings/page.tsx:273-285`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/settings/page.tsx#L273-L285) (`requestSaveCompliance`) only displays a success toast—zero backend persistence.
- **Fake "Automatic Provider Failover" toggle:** [`settings/page.tsx:287-305`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/settings/page.tsx#L287-L305) (`requestToggleFailover`) only toggles local React state—zero backend persistence.
- **Browser `alert()` on error:** [`settings/page.tsx:230`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/settings/page.tsx#L230) uses native `alert()` instead of an inline error banner.
- **Fix:** Add `POST /api/v1/admin/settings/compliance` (tier daily limits) and `POST /api/v1/admin/settings/failover` (auto-failover toggle + priority order), persisted in `SystemConfig` with audit logs, and wire the UI to them.

### 5. Payout Rails & Failover Page (`/wallet`) & Dashboard Rail Switcher (`/dashboard`)
- **Silent error swallowing / fake success:** [`wallet/page.tsx:25-42`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/wallet/page.tsx#L25-L42) and [`dashboard/page.tsx:73-106`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/dashboard/page.tsx#L73-L106) do not check `res.ok` and fall back to `"mock mode"` on failure, misleading operators.
- **Hardcoded failover visualization:** `Bachs → Squad` is static JSX; operators cannot reorder failover priority or see real failure counts / provider health.
- **Stale default state:** `activeRailId` initializes to `'PAYSTACK'` even though `AdminPayoutRail['id']` is `'SQUAD' | 'BACHS'`.
- **Fix:** Validate `res.ok`, surface real API errors, make failover order configurable via backend config, and dynamically render provider filter options in `/transactions`.

---

## P2 — Unfinished / Missing Core Operations Features

1. **User Detail Page (`/users/[id]`) Enhancements**
   - Replace hardcoded `user.balanceUSDC * 1585.5` ([`users/[id]/page.tsx:161`](file:///home/ahmadou/metropolis/apps/admin/src/app/(dashboard)/users/%5Bid%5D/page.tsx#L161)) with the live FX rate from `/api/admin/rates`.
   - Replace hardcoded daily limits (`₦10M / ₦1M / ₦100k`) with live tier limits from backend config.
   - Add dedicated `GET /api/v1/admin/users/:id` endpoint (currently `getUserDetail()` fetches *every* user in the DB via `loadUsers()` and runs `.find()` client-side!).
   - Show the user's **recent spend transactions**, **on-chain deposits**, and **ledger entries** directly on their profile.
   - Add **Freeze / Unfreeze Account** action (with confirmation modal & audit log) for compliance/fraud response.

2. **KYC Document & Liveness Inspection Modal (`/kyc`)**
   - Add search, status filter (`ALL | PENDING | VERIFIED | REJECTED`), and a detail modal showing submitted identity metadata, provider response, liveness score, and rejection reason input.

3. **Operator Alerts Management (`/deposits` & `/dashboard`)**
   - Currently alerts are read-only cards (`alerts.slice(0, 4)`) with no way to **acknowledge** or **resolve** them, and no alert badge in the sidebar/topbar.
   - Add `POST /api/v1/admin/operator-alerts/:id/resolve` + a dedicated view or drawer to inspect all alerts and mark them resolved.

4. **Transactions Management (`/transactions`)**
   - Add **date range filter**, **pagination** (server-side `page` & `limit`), and **flag suspicious transaction** / **recheck status** actions inside the transaction detail modal.

5. **Dedicated Reconciliation View**
   - Add a **Reconciliation** section/tab comparing total confirmed on-chain crypto deposits (per chain) vs. total NGN payouts disbursed vs. unbacked float exposure, with one-click date-filtered CSV export.

6. **Chain Config Edit & RPC Health Check (`/chains`)**
   - Allow **editing** an existing custom EVM chain's RPC URL, fallback RPC, or confirmation threshold without deleting and re-adding it.
   - Add a **"Test RPC"** button to verify latency and `eth_chainId` match before saving.

---

## P3 — UX, Reliability & Polish

- **Global Toast / Error Notification System:** Replace scattered `setNotice` / `setTimeout` / `alert()` patterns with a unified toast provider and inline error states on every page (never silently show empty state or fake success when an API call fails).
- **Real-Time / Auto-Refresh Controls:** Add a manual **Refresh** button + optional auto-refresh toggle (e.g., every 30s) on `/dashboard`, `/deposits`, `/transactions`, and `/rates`, with a "Last updated" timestamp.
- **Upgrade ⌘K Command Search (`command-search-modal.tsx`):** Support searching **live users (by email/name)**, **transaction references**, and **deposit tx hashes**—not just static page links—plus keyboard arrow navigation (`↑`/`↓`/`Enter`).
- **Dynamic Custody Track Badge:** Replace hardcoded `"Track A Self-Custody"` / `"Track A · Privy KMS"` labels on `/dashboard`, `/deposits`, and `/users/[id]` with the live `custodyTrack` returned by `/api/admin/config`.
- **Pagination & Server-Side Filtering:** Update `/api/v1/admin/users`, `/api/v1/admin/transactions`, and `/api/v1/admin/deposits` to support `page`, `limit`, `search`, and `status` query params so the console scales beyond a few hundred rows.

---

## Phased Execution Roadmap

### Phase 1 — Security & Broken Wiring (P0 + Critical P1)
- [x] Remove `'admin123'` backdoor in `apps/admin/src/app/api/auth/login/route.ts`
- [x] Harden `middleware.ts` & `apps/admin/src/app/api/admin/[...slug]/route.ts` (verify session cookie, forward Bearer token server-side, return 401 JSON for `/api/admin/*`, support streaming `text/csv`)
- [x] Fix all 3 `exportCSV` buttons to use `/api/admin/reconciliation/export-csv`

### Phase 2 — Complete Backend Endpoints & Wire Fake Controls (P1)
- [x] Implement `GET /api/v1/admin/kyc` and `POST /api/v1/admin/kyc/:userId/decision`; wire `/kyc` and `/users/[id]`
- [x] Implement `GET /api/v1/admin/rates`, `POST /api/v1/admin/rates/spread`, and `DELETE /api/v1/admin/rate-override`; wire `/rates` and `/dashboard`
- [x] Implement `POST /api/v1/admin/settings/compliance` and `POST /api/v1/admin/settings/failover`; wire `/settings`
- [x] Fix error handling & remove silent mock-mode fallbacks in `/wallet` and `/dashboard`

### Phase 3 — Core Ops & Compliance Depth (P2)
- [x] Add `GET /api/v1/admin/users/:id` with transactions, deposits, ledger entries, live FX valuation, and account freeze/unfreeze
- [x] Add KYC review modal (filters, search, rejection reason)
- [x] Add Operator Alerts resolve endpoint + UI Resolve action on `/deposits`
- [x] Add Chain RPC health test (`POST /api/v1/admin/chains/test-rpc`) on `/chains`
- [x] Upgrade `exportReconciliationCSV` to query real `SpendTransaction` rows with date-range filtering & audit logging

### Phase 4 — UX & Scale Polish (P3)
- [x] Replace browser `alert()` and silent mock fallbacks with inline error/success banners across all pages
- [x] Add manual refresh buttons on `/dashboard`, `/kyc`, `/rates`, `/transactions`, and `/users/[id]`
- [x] Upgrade ⌘K Command Search with keyboard navigation (`↑`/`↓`/`Enter`) and live user & transaction lookup
- [ ] Add server-side pagination query params for Users, Transactions, and Deposits (next iteration if needed as dataset grows)

