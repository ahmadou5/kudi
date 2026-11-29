import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const statements = [
  `CREATE EXTENSION IF NOT EXISTS pgcrypto`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "kycMethod" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "pinHash" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "expoPushToken" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "role" TEXT NOT NULL DEFAULT 'USER'`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE'`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "username" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT`,
  `DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'LedgerEntry' AND column_name = 'type' AND data_type <> 'text'
    ) THEN
      ALTER TABLE "LedgerEntry" ALTER COLUMN type TYPE TEXT USING type::text;
    END IF;
  END
  $$`,
  `DO $$
  BEGIN
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'LedgerEntry' AND column_name = 'metadata' AND data_type <> 'text'
    ) THEN
      ALTER TABLE "LedgerEntry" ALTER COLUMN metadata TYPE TEXT USING metadata::text;
    END IF;
  END
  $$`,
  `CREATE TABLE IF NOT EXISTS "LedgerEntryDuplicateArchive" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ledgerEntryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    type TEXT NOT NULL,
    "amountUSDC" DOUBLE PRECISION NOT NULL,
    "resultingBalanceUSDC" DOUBLE PRECISION NOT NULL,
    "referenceId" TEXT NOT NULL,
    metadata TEXT,
    "originalCreatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    reason TEXT NOT NULL
  )`,
  `ALTER TABLE "LedgerEntryDuplicateArchive" ALTER COLUMN metadata TYPE TEXT USING metadata::text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "LedgerEntryDuplicateArchive_ledgerEntryId_key" ON "LedgerEntryDuplicateArchive" ("ledgerEntryId")`,
  `CREATE INDEX IF NOT EXISTS "LedgerEntryDuplicateArchive_reference_idx" ON "LedgerEntryDuplicateArchive" (type, "referenceId")`,
  `WITH ranked AS (
    SELECT id, "userId", type::text AS type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt",
           ROW_NUMBER() OVER (PARTITION BY type::text, "referenceId" ORDER BY "createdAt" ASC, id ASC) AS rn
    FROM "LedgerEntry"
  )
  INSERT INTO "LedgerEntryDuplicateArchive" (id, "ledgerEntryId", "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "originalCreatedAt", reason)
  SELECT gen_random_uuid()::text, id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt", 'DEDUP_BEFORE_LEDGER_UNIQUE_INDEX'
  FROM ranked
  WHERE rn > 1
  ON CONFLICT ("ledgerEntryId") DO NOTHING`,
  `WITH ranked AS (
    SELECT id, ROW_NUMBER() OVER (PARTITION BY type::text, "referenceId" ORDER BY "createdAt" ASC, id ASC) AS rn
    FROM "LedgerEntry"
  )
  DELETE FROM "LedgerEntry" le
  USING ranked r
  WHERE le.id = r.id AND r.rn > 1`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "LedgerEntry_type_referenceId_key" ON "LedgerEntry" (type, "referenceId")`,
  `CREATE TABLE IF NOT EXISTS "Deposit" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    "walletAddress" TEXT NOT NULL,
    chain TEXT NOT NULL,
    "tokenSymbol" TEXT NOT NULL,
    "amountUSDC" DOUBLE PRECISION NOT NULL,
    signature TEXT NOT NULL UNIQUE,
    "blockNumber" INTEGER,
    "creditStatus" TEXT NOT NULL DEFAULT 'CREDITED',
    "cashOutType" TEXT,
    "cashOutStatus" TEXT,
    "cashOutTxHash" TEXT,
    "payoutTxId" TEXT,
    "payoutProvider" TEXT,
    "payoutBankCode" TEXT,
    "payoutAccount" TEXT,
    "payoutAmountNGN" INTEGER,
    "creditedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "Deposit_userId_createdAt_idx" ON "Deposit" ("userId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Deposit_cashOutStatus_createdAt_idx" ON "Deposit" ("cashOutStatus", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Deposit_chain_createdAt_idx" ON "Deposit" (chain, "createdAt")`,

  `CREATE TABLE IF NOT EXISTS "BalanceAccount" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    asset TEXT NOT NULL DEFAULT 'USDC',
    "availableUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "reservedUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    version INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BalanceAccount_userId_asset_key" UNIQUE ("userId", asset)
  )`,
  `CREATE INDEX IF NOT EXISTS "BalanceAccount_userId_idx" ON "BalanceAccount" ("userId")`,

  `CREATE TABLE IF NOT EXISTS "Withdrawal" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    reference TEXT NOT NULL UNIQUE,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    "amountUSDC" DOUBLE PRECISION NOT NULL,
    "feeUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0.01,
    "toAddress" TEXT NOT NULL,
    chain TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'PENDING',
    "txHash" TEXT,
    "blockNumber" INTEGER,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "Withdrawal_status_nextAttemptAt_idx" ON "Withdrawal" (status, "nextAttemptAt")`,
  `CREATE INDEX IF NOT EXISTS "Withdrawal_userId_createdAt_idx" ON "Withdrawal" ("userId", "createdAt")`,

  `CREATE TABLE IF NOT EXISTS "WorkerHeartbeat" (
    id TEXT PRIMARY KEY,
    role TEXT NOT NULL,
    hostname TEXT,
    pid INTEGER,
    "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "WorkerHeartbeat_role_lastSeen_idx" ON "WorkerHeartbeat" (role, "lastSeen")`,

  `CREATE TABLE IF NOT EXISTS "SpendLimitWindow" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL,
    "spentDate" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SpendLimitWindow_userId_spentDate_key" UNIQUE ("userId", "spentDate")
  )`,
  `CREATE INDEX IF NOT EXISTS "SpendLimitWindow_userId_spentDate_idx" ON "SpendLimitWindow" ("userId", "spentDate")`,

  `CREATE TABLE IF NOT EXISTS "SpendLimitEntry" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    reference TEXT NOT NULL UNIQUE,
    "sourceType" TEXT NOT NULL,
    "amountUSDC" DOUBLE PRECISION NOT NULL,
    "amountNGN" DOUBLE PRECISION NOT NULL,
    "limitNGN" DOUBLE PRECISION NOT NULL,
    "spentDate" TIMESTAMP(3) NOT NULL,
    status TEXT NOT NULL DEFAULT 'APPLIED',
    "releasedAt" TIMESTAMP(3),
    "releaseReason" TEXT,
    metadata TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "SpendLimitEntry_userId_spentDate_status_idx" ON "SpendLimitEntry" ("userId", "spentDate", status)`,
  `CREATE INDEX IF NOT EXISTS "SpendLimitEntry_reference_idx" ON "SpendLimitEntry" (reference)`,

  `CREATE TABLE IF NOT EXISTS "ReconciliationSnapshot" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "totalLiabilityUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalAvailableUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "totalReservedUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pendingCashOutUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "confirmedCashOutUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "failedCashOutUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "unbackedExposureUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "pendingWithdrawalUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "processingWithdrawalUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "broadcastWithdrawalUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0,
    metadata TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "ReconciliationSnapshot_createdAt_idx" ON "ReconciliationSnapshot" ("createdAt")`,

  `CREATE TABLE IF NOT EXISTS "AdminAuditLog" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "actorId" TEXT,
    "actorEmail" TEXT,
    action TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    details TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "AdminAuditLog_action_createdAt_idx" ON "AdminAuditLog" (action, "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "AdminAuditLog_targetType_targetId_idx" ON "AdminAuditLog" ("targetType", "targetId")`,

  `CREATE TABLE IF NOT EXISTS "OperatorAlert" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    type TEXT NOT NULL,
    severity TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'OPEN',
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    reference TEXT,
    metadata TEXT,
    "acknowledgedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "OperatorAlert_status_createdAt_idx" ON "OperatorAlert" (status, "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "OperatorAlert_type_reference_idx" ON "OperatorAlert" (type, reference)`,

  `ALTER TABLE "Wallet" ADD COLUMN IF NOT EXISTS "privyWalletId" TEXT`,
  `ALTER TABLE "Wallet" ADD COLUMN IF NOT EXISTS "custodyType" TEXT NOT NULL DEFAULT 'SERVER_CUSTODY'`,
  `ALTER TABLE "Wallet" ADD COLUMN IF NOT EXISTS metadata TEXT`,
  `ALTER TABLE "Withdrawal" ADD COLUMN IF NOT EXISTS "feeUSDC" DOUBLE PRECISION NOT NULL DEFAULT 0.01`,
  `UPDATE "Wallet"
   SET "custodyType" = 'UNKNOWN', "privyWalletId" = NULL
   WHERE "privyWalletId" LIKE 'privy_srv_wlet_%'`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "pinHash" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "expoPushToken" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "role" TEXT NOT NULL DEFAULT 'USER'`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "passwordHash" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'ACTIVE'`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "kycMethod" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "username" TEXT`,
  `ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "avatarUrl" TEXT`,
  `CREATE TABLE IF NOT EXISTS "AppConfig" (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS "GasDrip" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "walletAddress" TEXT NOT NULL,
    chain TEXT NOT NULL,
    "amountNative" DOUBLE PRECISION NOT NULL,
    "txHash" TEXT NOT NULL UNIQUE,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'BROADCAST',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "GasDrip_walletAddress_createdAt_idx" ON "GasDrip" ("walletAddress", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "GasDrip_chain_createdAt_idx" ON "GasDrip" (chain, "createdAt")`,
  `CREATE TABLE IF NOT EXISTS "ReferralCode" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL,
    code TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_userId_key" ON "ReferralCode" ("userId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ReferralCode_code_key" ON "ReferralCode" (code)`,
  `CREATE TABLE IF NOT EXISTS "Referral" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    code TEXT NOT NULL,
    "referrerId" TEXT NOT NULL,
    "inviteeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Referral_inviteeId_key" ON "Referral" ("inviteeId")`,
  `CREATE INDEX IF NOT EXISTS "Referral_referrerId_createdAt_idx" ON "Referral" ("referrerId", "createdAt")`,

  // SpendTransaction — payout receipts (status lifecycle: PENDING → SUCCESS | REVERSED)
  `CREATE TABLE IF NOT EXISTS "SpendTransaction" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    reference TEXT NOT NULL UNIQUE,
    "amountUSDC" DOUBLE PRECISION NOT NULL,
    "exchangeRateNGN" DOUBLE PRECISION NOT NULL,
    "amountNGN" DOUBLE PRECISION NOT NULL,
    "feeNGN" DOUBLE PRECISION NOT NULL,
    "recipientBankCode" TEXT NOT NULL,
    "recipientAccountNumber" TEXT NOT NULL,
    "recipientAccountName" TEXT NOT NULL,
    "payoutProvider" TEXT NOT NULL,
    "providerReference" TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING',
    "failureReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `ALTER TABLE "SpendTransaction" ADD COLUMN IF NOT EXISTS "providerReference" TEXT`,
  `CREATE INDEX IF NOT EXISTS "SpendTransaction_userId_idx" ON "SpendTransaction" ("userId")`,
  `CREATE INDEX IF NOT EXISTS "SpendTransaction_status_updatedAt_idx" ON "SpendTransaction" (status, "updatedAt")`
];

try {
  await prisma.$connect();
  let failures = 0;
  for (const statement of statements) {
    try {
      await prisma.$executeRawUnsafe(statement);
    } catch (stmtErr) {
      failures += 1;
      console.warn('[database] Runtime schema statement warning:', stmtErr?.message || stmtErr);
    }
  }
  console.log(
    failures === 0
      ? '[database] Runtime schema bootstrap complete'
      : `[database] Runtime schema bootstrap complete with ${failures} warning(s)`
  );
} catch (err) {
  console.warn('[database] Runtime schema bootstrap warning (database offline or unreachable):', err?.message || err);
} finally {
  await prisma.$disconnect().catch(() => {});
}

