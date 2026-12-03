# Kudi

> **Deposit stablecoins on-chain. Spend Naira directly to any Nigerian bank account at live rates.**

---

## The Problem

Millions of Nigerians and diaspora earners hold stablecoins (`USDC`, `AUSD`) to protect against FX volatility and move value across borders—but spending that money locally is still broken. Users are forced into slow, risky P2P marketplaces, lose value when pre-converting to Naira early, juggle complex external wallets across chains, and suffer failed payouts when a single local payment rail goes down.

**Kudi** lets users hold a dollar-pegged stablecoin balance and spend it directly as Naira to **any Nigerian bank account** in seconds—no P2P trading, no seed phrases, and no pre-conversion.

---

## How It Works

1. **Sign Up & Verify:** Users onboard with email/phone via **Privy** (auto-provisioning embedded **Monad/EVM** and **Solana** wallets) and complete **BVN/NIN + selfie KYC** via **Smile Identity** to unlock tiered spend limits.
2. **Deposit Stablecoins:** Users deposit **AUSD on Monad** or **USDC on Solana** (plus any admin-configured EVM chain) to their personal deposit address. Background **BullMQ** chain listeners confirm deposits and credit a unified USD-float ledger.
3. **Hold in USD, Convert at Spend:** Balances stay denominated in USD until the exact moment of spend. A live FX rate engine continuously prices spendable Naira (`balance × live_rate`).
4. **Instant Bank Payout:** Users enter any Nigerian bank account (auto-resolved to verify the recipient name), confirm with **PIN/biometrics**, and Kudi atomically debits the ledger and dispatches NGN via a **multi-provider payout router with automatic failover** (**Paystack → Monnify → Squad**).

---

## Key Features

- **Multi-Chain & Config-Driven:** Supports **AUSD (Agora) on Monad** and **USDC on Solana** out of the box, with a generalized EVM listener to add new chains/tokens from the admin dashboard without redeploying.
- **Zero-Friction Embedded Wallets:** Powered by **Privy** with a swappable `CustodyProvider` interface (self-custody for demo, drop-in VASP partner custody for production).
- **USD-Float Append-Only Ledger:** Concurrency-safe PostgreSQL ledger prevents double-spends and auto-reverses failed payouts.
- **Resilient NGN Payouts:** Unified adapter across **Paystack, Monnify, and Squad** with live provider switching and automatic failover.
- **Live FX Engine:** 30-second rate polling with spread control, multi-currency FX lookup, per-transaction rate audit logs, and admin override.
- **Compliance & Ops Ready:** Tiered **Smile Identity** KYC, PIN/biometric gating, digital receipts, and a full **Admin Console** for reconciliation, KYC review, and compliance exports.

---

## Tech Stack

- **Mobile App:** Expo (React Native), Expo Router, Privy Expo SDK, Zustand, TanStack Query, Socket.IO
- **Web & Admin Console:** Next.js 14, React, Tailwind CSS
- **Backend & Workers:** Fastify 5, TypeScript, Prisma + PostgreSQL, Redis + BullMQ, Zod
- **Chains & Web3:** Monad (EVM / Agora AUSD), Solana (USDC), Ethers.js v6, Privy, Alchemy
- **Payments, KYC & FX:** Paystack, Monnify, Squad, Smile Identity, OpenER-API / CoinGecko / ExchangeRate-API / Frankfurter
- **Monorepo:** Turborepo, pnpm Workspaces
