# Kudi Admin Console — Page-by-Page UI Context

> **Purpose:** Complete functional & content inventory of every page inside the Kudi Admin Console (`apps/admin`)—excluding the outer sidebar/shell—so a design/UI agent knows every data point, widget, table, form, modal, and interactive control on each screen and can craft targeted UI improvement prompts.

---

## Brand & Visual Direction (Apply Across All Pages)

- **Product:** Kudi (Metropolis) — crypto-to-fiat payment protocol where users deposit stablecoins (`AUSD` on Monad, `USDC` on Solana, plus configurable EVM chains) and spend directly as Naira (`NGN`) to any Nigerian bank account.
- **Visual Reference:** Expo.dev EAS dashboard aesthetics paired with Kudi's wallet identity.
- **Typography:** Pure **`Space Mono`** (`400` regular & `700` bold, `tabular-nums` for all numbers/money/IDs).
- **Color Palette (Dark Default / Light Supported):**
  - Canvas: `#0D0F10` · Flat card surface: `#121416` · Border: 1px hairline `#25292D`
  - Primary CTA: High-contrast monochrome pill (`#F2F4F7` bg / `#0D0F10` ink in dark mode)
  - Semantic accents: Emerald `#26CF7E` (money, settled, healthy), Amber `#F59E0B` (pending, warning, sweep attention), Coral `#EB5E5E` (failed, destructive, frozen)
- **Design Rules:** Flat crisp surfaces, no glassmorphism/blur bloat, no nested cards inside cards, no decorative glows, `rounded-xl` containers with 1px horizontal dividers, pill action buttons (`rounded-full`), segmented filter bars, and smooth shimmer skeletons for loading states.

---

## 1. Overview (`/dashboard`)
**File:** `apps/admin/src/app/(dashboard)/dashboard/page.tsx`

### What's on the page
1. **Project Header & View Tabs:**
   - 44px Kudi 3-arc logo (`/logos/kudi-icon.png`), `kudi` title, `Metropolis` badge, short subtitle.
   - Right-side actions: `Export CSV` button, `Refresh` button.
   - Tab strip underneath: `Overview` | `Activity`.
2. **5-Column Unified KPI Metric Strip:**
   - `24H PROCESSED VOLUME` (NGN total, USDC equivalent subtext, `%` delta badge)
   - `ACTIVE CUSTODY WALLETS` (count, chains subtext, `%` delta badge)
   - `LIVE EXCHANGE RATE` (`₦1,585.50`, blended P2P subtext, `%` delta badge)
   - `ACTIVE PAYOUT RAIL` (e.g., `Bachs VA`, failover order subtext, success `%`)
   - `UNBACKED EXPOSURE` (`$0.00` USDC, pending sweep subtext, `Backed` / `Cap` badge)
3. **Reconciliation Summary Strip:**
   - Inline 3-stat bar: `Recent On-Chain Inflow (USDC)` | `Recent Fiat Outflow (USDC)` | `Verified KYC Users (% & Tier 2 count)` + `Inspect sweep health →` link.
4. **Main 2/3 + 1/3 Split Row:**
   - **Left (2 cols) — Daily Settlement Volume Chart (`VolumeAreaChart`):** 7-day smooth SVG area/line chart (Mon–Sun) with hover tooltip showing USDC + NGN volume.
   - **Right (1 col) — FX Rate Engine Quick Control:** `Spread %` badge, large emerald `Active Spend Rate` (`₦1585.50 / USDC`) + market baseline, inline `Manual Override (NGN)` numeric input + `Apply` button, and `Open rate engine & feed logs →` link.
5. **Operations 2-Column Row:**
   - **Left — Payout Rail Router:** `Failover ready` badge, stacked list of payout providers (`Bachs Virtual Accounts`, `Squad GTCO Payout`) showing `Primary` badge, latency (`ms`), success `%`, NGN float pool, `Active` / `Set primary` button, failover sequence footer, and `Manage rails →` link.
   - **Right — Recent On-Chain Deposits:** Custody track badge (`Track A · Self-Custody`), list of latest 4 deposits with chain icon (`/logos/monad.png`, `/logos/solana.png`), chain name, token badge (`AUSD`/`USDC`), truncated tx hash, emerald amount (`+150.00 AUSD`), confirmation count, and `View all deposits →` link.
6. **Recent Spend Payouts Table:**
   - Columns: `REFERENCE`, `CUSTOMER` (name + email), `BENEFICIARY` (bank + acct # + acct name), `USDC`, `NGN`, `RAIL`, `STATUS` (`SUCCESS` / `PENDING` / `FAILED`), plus `View full registry →` link.
7. **Loading State:** Full-page shimmer skeleton (`DashboardSkeleton`) mirroring the header, tabs, 3-column card grid, and bottom table.

---

## 2. Spend Payouts (`/transactions`)
**File:** `apps/admin/src/app/(dashboard)/transactions/page.tsx`

### What's on the page
1. **Header & Export Controls:**
   - Title `Spend Payouts` + subtitle.
   - Right-side toolbar: `From` date picker, `To` date picker, `Refresh` button, `Export CSV` primary button (passes `from`/`to` dates to `/api/admin/reconciliation/export-csv`).
2. **Filter Bar:**
   - Search input (`Search reference, customer, or account...`).
   - Segmented status filter: `ALL` | `SUCCESS` | `PENDING` | `FAILED`.
   - Payout rail dropdown (`All Providers`, dynamically populated from active rails).
3. **Master Payouts Table (Paginated, 20/page):**
   - Columns: `REFERENCE` (ref + timestamp), `CUSTOMER` (name + email), `BENEFICIARY` (bank + acct # + acct name), `USDC`, `NGN DISBURSED` (NGN amount + `@ rate · Fee`), `RAIL`, `STATUS`, `ACTION` (`Details` button).
   - Pagination footer (`Showing X–Y of Z`, `Previous`, `page / total`, `Next`).
4. **Transaction Audit Trail Modal (on clicking `Details`):**
   - Status badge, Sweep / Treasury Backing block (sweep status, attempt count, sweep tx hash, sweep error), Disbursed Amount card (NGN + USDC @ rate), Rail & Router card (provider + fee), Beneficiary details, failure reason (if failed).

---

## 3. On-Chain Deposits (`/deposits`)
**File:** `apps/admin/src/app/(dashboard)/deposits/page.tsx`

### What's on the page
1. **Header & Quick Totals:**
   - Title `On-Chain Deposits`, `Track A · Privy KMS` badge, subtitle.
   - Right-side stat pills: `Swept` (USD total or count) and `Needs Action` (exhausted sweep count).
2. **Server-Computed Sweep Health Panel (when available):**
   - Status chips: `pending $`, `processing $`, `failed $ · blocked $`, `float exposure $`, `stale processing (>10m)`, `exhausted`.
   - Non-server-custody exposure breakdown.
   - **Unbacked Exposure** subsection: total unbacked USDC badge (green/amber/red by threshold), alert cap badge, last reconciliation snapshot badge, per-status breakdown chips.
3. **Open Operator Alerts Panel (when open alerts exist):**
   - 2-column grid of active alerts showing title, severity badge (`HIGH` / `CRITICAL` / `MEDIUM`), body preview, and inline `Resolve` button.
4. **Filter Bar:**
   - Search input (`Search by transaction hash or user...`), `Refresh` button, segmented chain filter (`ALL` | `Monad` | `Solana` | `Polygon`).
5. **Deposits Table:**
   - Columns: `TX HASH` (truncated + external block explorer link), `CHAIN` (chain + token badge), `CUSTOMER`, `AMOUNT` (`+150.00 AUSD`), `CONFS`, `CREDIT` (`CREDITED`), `SWEEP` (sweep status badge, error preview, inline `Retry` / `Recheck` actions), `TIME`.
6. **Deposit Detail Modal (`DepositDetailModal`):**
   - Opens on row click; displays full tx hash, wallet address, custody mode (`SERVER_CUSTODY` / `NO_SERVER_KEY`), Privy wallet ID, sweep attempts, sweep tx hash, error details, and Retry/Recheck triggers.

---

## 4. Users & Wallets (`/users` & `/users/[id]`)
**Files:** `apps/admin/src/app/(dashboard)/users/page.tsx` & `apps/admin/src/app/(dashboard)/users/[id]/page.tsx`

### Users Directory (`/users`)
1. **Header:** Title `Users & Wallets` + subtitle.
2. **3-Column Unified Metric Strip:** `Registered Users`, `Tier 2 Verified (BVN/NIN)`, `Total Float Balance (USDC)`.
3. **Filter Bar:** Search input (name, email, phone) + segmented KYC tier filter (`ALL` | `TIER_2` | `TIER_1` | `UNVERIFIED`).
4. **Users Table:**
   - Columns: `CUSTOMER PROFILE` (name + email), `ROLE` (`ADMIN` / `USER`), `PHONE NUMBER`, `KYC TIER`, `KYC STATUS`, `FLOAT BALANCE` (`$342.50 USDC`), `TOTAL NGN SPENT`, `WALLETS` (`2 chains`), `ACTION` (`Manage →`).

### User Account Detail (`/users/[id]`)
1. **Top Nav Row:** `← Back to Users Directory` + `Refresh` button.
2. **Profile Header Card:**
   - Initials avatar, Full Name, badges (`USER`/`ADMIN`, `ACTIVE`/`FROZEN`, `KYC Status`, `KYC Tier`), email · phone · join date.
   - Right-side action bar: `Freeze` / `Unfreeze`, `Make Admin` / `Demote`, `Tier 2`, `Tier 1`.
3. **3-Column Unified Financial Strip:** `Current Spendable Float` (USDC + live NGN value @ current FX rate), `Total Fiat Disbursed` (NGN + tx count), `Daily Transfer Limit` (`₦5M` / `₦50k` / `₦0`).
4. **2-Column Wallets & Virtual Accounts Row:**
   - **Left — Linked Deposit Wallets:** Per-chain deposit addresses with custody type and one-click copy button.
   - **Right — Dedicated Virtual NGN Accounts:** Bank name, `ACTIVE` badge, account number, account name.
5. **Customer Activity & Ledger History Card:**
   - Segmented tabs (`Spends` | `Deposits` | `Ledger`) rendering tables of that user's recent 25 spend payouts, on-chain deposits, and immutable ledger delta entries.

---

## 5. KYC Desk (`/kyc`)
**File:** `apps/admin/src/app/(dashboard)/kyc/page.tsx`

### What's on the page
1. **Header:** Title `KYC Compliance` + subtitle; right-side active identity provider badge (`Provider: DOJAH / SUMSUB` or `No provider configured`) + `Refresh` button.
2. **Filter Bar:** Search input (applicant name, email, document) + segmented status tabs (`ALL` | `PENDING (N)` | `VERIFIED` | `REJECTED`).
3. **KYC Queue Table:**
   - Columns: `APPLICANT PROFILE` (link to `/users/[id]`), `SUBMITTED DOCUMENTS` (method + masked BVN/NIN), `TIER`, `LIVENESS SCORE` (`98.6% Biometric Match`), `STATUS`, `UPDATED AT`, `COMPLIANCE DECISION` (`Review` button + quick `Approve` button for pending items).
4. **KYC Inspection & Decision Modal (on clicking `Review`):**
   - Applicant summary, Document Method & Current Status cards, interactive Tier selector (`TIER_1` | `TIER_2`), optional Rejection Reason textarea (sent to user), `Open Full Profile` link, `Reject` button, and `Approve TIER_X` button.

---

## 6. Payout Rails (`/wallet`)
**File:** `apps/admin/src/app/(dashboard)/wallet/page.tsx`

### What's on the page
1. **Header:** Title `Payout Rails & Treasury` + subtitle + `Export Audit CSV` primary button.
2. **Provider Cards Grid (2-col for 2 rails, 3-col for 3+):**
   - Per provider (`Bachs Virtual Accounts`, `Squad GTCO Payout`, etc.):
     - Name + `• ACTIVE PRIMARY` or `HOT STANDBY` badge
     - `Available Float Pool` (large emerald NGN balance)
     - 2-column telemetry box (`Latency ms` | `Success %`)
     - `Supported Rails` bullet list
     - Full-width `Currently Primary Rail` / `Set as Primary Rail` action button
3. **Failover Architecture Visualization Card:**
   - Horizontal priority chain (`1: Primary Rail → 2: Hot Standby`) showing automatic failover flow.

---

## 7. FX Rate Engine (`/rates`)
**File:** `apps/admin/src/app/(dashboard)/rates/page.tsx`

### What's on the page
1. **Header:** Title `FX Rate Engine` (+ `MANUAL OVERRIDE` badge when active), subtitle; right-side `Updated: ...` health badge + `Refresh` button.
2. **3-Column Rate Cards Row:**
   - **Active Conversion Rate:** Highlighted emerald box showing live/fixed `₦1585.50` per `1.00 USDC / AUSD` + active `Spread Buffer %`.
   - **Upstream Bid Feed:** Market bid baseline, blended raw rate, `Feed Health` (`HEALTHY` / `STALE`), latest source name.
   - **Upstream Ask Feed:** Market ask baseline, count of logged snapshots, `Mode` (`AUTO ORACLE` / `MANUAL OVERRIDE`).
3. **2-Column Control Forms:**
   - **Manual Rate Override:** Numeric input (`NGN / USDC`), `Broadcast Rate Override` primary button, and conditional `Revert to Live Oracle` button when an override is active.
   - **Spread Margin Buffer:** Numeric percentage input (`0–15%`) + `Save Spread Buffer` button.
4. **Recent Rate Feed Snapshots Table:**
   - Latest persisted `RateFeedLog` rows: `Timestamp`, `Source`, `Bid (NGN)`, `Ask (NGN)`, `Blended Spend Rate`.

---

## 8. Chains & Custody (`/chains`)
**File:** `apps/admin/src/app/(dashboard)/chains/page.tsx`

### What's on the page
1. **Global Chain Mode Card:**
   - `SINGLE-CHAIN MODE` / `MULTI-CHAIN MODE` badge + `X / Y ACTIVE` counter.
   - Quick mode toggle pills: `Multi-Chain (All)`, `Solana Only`, `Monad Only`, plus one-click focus pills for any custom EVM chain.
2. **Active Deposit Listeners & RPC Endpoints Card:**
   - Header actions: `Refresh` + `+ Add EVM Chain` primary button.
   - Per-chain list rows (`Monad Metropolis Testnet`, `Solana (Dedicated SPL)`, `Polygon PoS`, custom EVM chains):
     - Status dot, Chain Name, chain ID / type pill (`eip155:10143` / `Solana`), token & decimals pill (`AUSD · 6 dec`), `Custom EVM` badge
     - Right-side controls: `ONLINE & POLLING` / `SUSPENDED` badge, `Deposits ON/OFF` toggle pill, `Withdrawals ON/OFF` toggle pill, `Suspend` / `Enable Chain` button, and delete icon (for custom chains)
     - Metadata row: RPC host, Confirmations count, Explorer name, copyable `Contract` address, copyable `Treasury` address
3. **Custody Architecture Mode Card:**
   - `SRS §1.6 Compliant` badge, explanation of Track A vs Track B, and segmented toggle (`Track A (Self-Custody)` | `Track B (Licensed VASP)`).
4. **Add Custom EVM Chain Modal:**
   - Quick preset chips (`Base`, `Polygon`, `Arbitrum`, `Optimism`, `BNB Chain`, `Custom`), Chain Name / Short Name / Slug ID / EVM Chain ID inputs, Primary RPC URL with inline **`Test RPC`** health/latency button, Fallback RPC URL, ERC-20 Token Contract / Symbol / Decimals, Treasury override, Confirmation threshold, Explorer URL template & Name, Accent color picker.

---

## 9. Broadcasts (`/notifications`)
**File:** `apps/admin/src/app/(dashboard)/notifications/page.tsx`

### What's on the page
1. **Header:** Title `Broadcast Alerts` + subtitle.
2. **Compose Global Broadcast Form Card:**
   - `Notification Title` input
   - `Target Audience` selector (`All Active Customers`, `Tier 2 KYC Verified Only`, `Active Depositors`)
   - `Channel` selector (`Expo Push Notification`, `In-App Banner`, `Transactional Email`)
   - `Notification Message Body` textarea
   - `Send Broadcast Alert` primary button with delivery feedback banner (targeted count + Expo push delivered count).
3. **Past Broadcast Dispatches Table:**
   - Columns: `TITLE & MESSAGE`, `AUDIENCE` badge, `CHANNEL`, `DELIVERED` (push sent + targeted users), `SENT AT`.

---

## 10. Settings & Audit (`/settings`)
**File:** `apps/admin/src/app/(dashboard)/settings/page.tsx`

### What's on the page
1. **Header:** Title `Settings & Audit` + subtitle (+ active red Maintenance Mode banner when enabled).
2. **Central Treasury Vault Addresses Card:**
   - 2-column display for `Solana Central Treasury` and `Monad EVM Central Treasury` with copyable addresses (or amber warning when env var is unset).
3. **Infrastructure Health & Node Telemetry Card:**
   - 5-column status strip: `Fastify REST API`, `PostgreSQL Prisma`, `Redis & BullMQ`, `Monad Testnet RPC`, `Solana Mainnet RPC` (`HEALTHY` / `DEGRADED` / `DOWN`).
4. **2-Column Operations & Compliance Row:**
   - **Left — Platform Maintenance Mode:** Current status badge (`DISABLED (LIVE)` / `ENABLED`), `Enable/Disable Maintenance` button (opens `ConfirmActionModal`), customizable mobile upgrade message textarea, estimated duration (minutes) input, `Update Maintenance Details` button.
   - **Right — Stacked Cards:**
     - **Payment Rails & Failover:** `Automatic Provider Failover` toggle button (`ENABLED` / `DISABLED`) with confirmation modal.
     - **Compliance Limits & Bounds:** `Tier 2 Max Daily Limit (NGN)` input + `Save Compliance Parameters` button.
5. **Identity Verification Provider Card:**
   - Active provider status row + `Dojah` and `Sumsub` rows showing credential configuration badges (`CONFIGURED` / `NO KEYS`) and `Switch to Dojah` / `Switch to Sumsub` buttons.
6. **Treasury & Gas Runway Card:**
   - Live native gas balances (`SOL` / `MON`) and estimated sweep runway per chain.
7. **Sweep Health Card:**
   - Server-computed pending/processing/failed/blocked/stale sweep metrics.
8. **Crypto Sweep & Gas Policy Management Card:**
   - 2-option selector (`Auto Fallback (Recommended)` | `Privy Gas Relayer`), `Gas Payment Mode` (`TREASURY_FEE_PAYER`), inline after-save audit receipt (`changed by`, `changed at`, `previous → new`, `audit id`), and `Save Sweep Policy` button.
9. **Treasury Drip Ledger Card:**
   - 24h summary badges (`drips`, `confirmed`, `timed out`, `broadcast`, native `SOL`/`MON` spent) + table (`Time`, `Chain`, `Wallet`, `Amount`, `Tx` explorer link, `Trigger`, `Result` + failure cause chip).
10. **Administrative Action Audit Log Card:**
    - Immutable table of last 50 admin actions (`Timestamp`, `Operator Email`, `Action Type` badge, `Details`).

---

## Suggested Focus Areas for a UI Improvement Prompt

When prompting a UI agent to elevate these pages further, the highest-leverage improvements are:
1. **Information Hierarchy & Visual Scannability:** Differentiate primary actions from secondary metadata, reduce visual weight of low-priority labels, and ensure dense tables breathe cleanly without wrapping or clipping.
2. **Settings Page Organization (`/settings`):** Currently 10 stacked cards on one long scroll—group into clean Expo.dev-style **sub-tabs** (`General & Maintenance` | `Treasury & Sweeps` | `Compliance & KYC` | `Audit Logs`) so operators never scroll through 1,000px+ of mixed settings.
3. **Interactive Data Visualization:** Upgrade the 7-day volume chart on `/dashboard` and add a **24h FX rate sparkline/line chart** on `/rates` sourced from `RateFeedLog`.
4. **Micro-States & Feedback:** Consistent inline confirmation states, crisp empty states matching Expo.dev's reference cards, and purposeful hover/focus states across every table row and interactive control.

