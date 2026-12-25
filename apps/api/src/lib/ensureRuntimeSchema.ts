import type { PrismaClient } from '@kudi/database';

function addColumnIfMissing(table: string, column: string, definition: string): string {
  return `DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = '${table}'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = '${table}' AND column_name = '${column}'
  ) THEN
    ALTER TABLE "${table}" ADD COLUMN IF NOT EXISTS "${column}" ${definition};
  END IF;
END
$$`;
}

function alterColumnToTextIfNeeded(table: string, column: string): string {
  return `DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = '${table}'
      AND column_name = '${column}'
      AND data_type <> 'text'
  ) THEN
    ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE TEXT USING "${column}"::text;
  END IF;
END
$$`;
}

const RUNTIME_SCHEMA_STATEMENTS: string[] = [
  `CREATE EXTENSION IF NOT EXISTS pgcrypto`,

  // 1. User column upgrades & KYC indexes
  addColumnIfMissing('User', 'kycMethod', 'TEXT'),
  addColumnIfMissing('User', 'kycBvnHash', 'TEXT'),
  addColumnIfMissing('User', 'kycNinHash', 'TEXT'),
  addColumnIfMissing('User', 'kycRejectionReason', 'TEXT'),
  addColumnIfMissing('User', 'pinHash', 'TEXT'),
  addColumnIfMissing('User', 'expoPushToken', 'TEXT'),
  addColumnIfMissing('User', 'role', `TEXT NOT NULL DEFAULT 'USER'`),
  addColumnIfMissing('User', 'passwordHash', 'TEXT'),
  addColumnIfMissing('User', 'status', `TEXT NOT NULL DEFAULT 'ACTIVE'`),
  addColumnIfMissing('User', 'username', 'TEXT'),
  addColumnIfMissing('User', 'avatarUrl', 'TEXT'),
  `CREATE INDEX IF NOT EXISTS "User_kycBvnHash_idx" ON "User" ("kycBvnHash")`,
  `CREATE INDEX IF NOT EXISTS "User_kycNinHash_idx" ON "User" ("kycNinHash")`,

  // 2. VirtualAccount table & global bank columns
  `CREATE TABLE IF NOT EXISTS "VirtualAccount" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    "accountNumber" TEXT NOT NULL,
    "accountName" TEXT NOT NULL,
    "bankName" TEXT NOT NULL,
    "bankCode" TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'NGN',
    provider TEXT NOT NULL,
    "routingNumber" TEXT,
    iban TEXT,
    "sortCode" TEXT,
    "bicSwift" TEXT,
    "bankAddress" TEXT,
    metadata TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  addColumnIfMissing('VirtualAccount', 'routingNumber', 'TEXT'),
  addColumnIfMissing('VirtualAccount', 'iban', 'TEXT'),
  addColumnIfMissing('VirtualAccount', 'sortCode', 'TEXT'),
  addColumnIfMissing('VirtualAccount', 'bicSwift', 'TEXT'),
  addColumnIfMissing('VirtualAccount', 'bankAddress', 'TEXT'),
  addColumnIfMissing('VirtualAccount', 'metadata', 'TEXT'),
  `CREATE UNIQUE INDEX IF NOT EXISTS "VirtualAccount_provider_accountNumber_key" ON "VirtualAccount" (provider, "accountNumber")`,

  // 3. Wallet column upgrades
  addColumnIfMissing('Wallet', 'privyWalletId', 'TEXT'),
  addColumnIfMissing('Wallet', 'custodyType', `TEXT NOT NULL DEFAULT 'SERVER_CUSTODY'`),
  addColumnIfMissing('Wallet', 'metadata', 'TEXT'),
  `UPDATE "Wallet"
   SET "custodyType" = 'UNKNOWN', "privyWalletId" = NULL
   WHERE "privyWalletId" LIKE 'privy_srv_wlet_%'`,

  // 4. LedgerEntry normalization & dedup
  alterColumnToTextIfNeeded('LedgerEntry', 'type'),
  alterColumnToTextIfNeeded('LedgerEntry', 'metadata'),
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
  alterColumnToTextIfNeeded('LedgerEntryDuplicateArchive', 'metadata'),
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

  // 5. Deposit
  `CREATE TABLE IF NOT EXISTS "Deposit" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    "walletAddress" TEXT NOT NULL,
    chain TEXT NOT NULL,
    "tokenSymbol" TEXT NOT NULL,
    "amountUSDC" DOUBLE PRECISION NOT NULL,
    signature TEXT NOT NULL UNIQUE,
    "blockNumber" INTEGER,
    "privyWalletId" TEXT,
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
  addColumnIfMissing('Deposit', 'privyWalletId', 'TEXT'),
  `CREATE INDEX IF NOT EXISTS "Deposit_userId_createdAt_idx" ON "Deposit" ("userId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Deposit_cashOutStatus_createdAt_idx" ON "Deposit" ("cashOutStatus", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Deposit_chain_createdAt_idx" ON "Deposit" (chain, "createdAt")`,

  // 6. BalanceAccount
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

  // 7. Withdrawal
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
  addColumnIfMissing('Withdrawal', 'feeUSDC', 'DOUBLE PRECISION NOT NULL DEFAULT 0.01'),
  `CREATE INDEX IF NOT EXISTS "Withdrawal_status_nextAttemptAt_idx" ON "Withdrawal" (status, "nextAttemptAt")`,
  `CREATE INDEX IF NOT EXISTS "Withdrawal_userId_createdAt_idx" ON "Withdrawal" ("userId", "createdAt")`,

  // 8. SpendTransaction
  `CREATE TABLE IF NOT EXISTS "SpendTransaction" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    reference TEXT NOT NULL UNIQUE,
    "amountUSDC" DOUBLE PRECISION NOT NULL,
    "exchangeRateNGN" DOUBLE PRECISION NOT NULL,
    "amountNGN" DOUBLE PRECISION NOT NULL,
    "feeNGN" DOUBLE PRECISION NOT NULL,
    currency TEXT NOT NULL DEFAULT 'NGN',
    "recipientBankCode" TEXT NOT NULL,
    "recipientAccountNumber" TEXT NOT NULL,
    "recipientAccountName" TEXT NOT NULL,
    "payoutProvider" TEXT NOT NULL,
    "providerReference" TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING',
    "failureReason" TEXT,
    "flaggedSuspicious" BOOLEAN NOT NULL DEFAULT false,
    "flagReason" TEXT,
    "flaggedAt" TIMESTAMP(3),
    "flaggedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  addColumnIfMissing('SpendTransaction', 'providerReference', 'TEXT'),
  addColumnIfMissing('SpendTransaction', 'currency', `TEXT NOT NULL DEFAULT 'NGN'`),
  addColumnIfMissing('SpendTransaction', 'flaggedSuspicious', 'BOOLEAN NOT NULL DEFAULT false'),
  addColumnIfMissing('SpendTransaction', 'flagReason', 'TEXT'),
  addColumnIfMissing('SpendTransaction', 'flaggedAt', 'TIMESTAMP(3)'),
  addColumnIfMissing('SpendTransaction', 'flaggedBy', 'TEXT'),
  `CREATE INDEX IF NOT EXISTS "SpendTransaction_userId_idx" ON "SpendTransaction" ("userId")`,
  `CREATE INDEX IF NOT EXISTS "SpendTransaction_reference_idx" ON "SpendTransaction" (reference)`,
  `CREATE INDEX IF NOT EXISTS "SpendTransaction_status_updatedAt_idx" ON "SpendTransaction" (status, "updatedAt")`,
  `CREATE INDEX IF NOT EXISTS "SpendTransaction_flaggedSuspicious_createdAt_idx" ON "SpendTransaction" ("flaggedSuspicious", "createdAt")`,

  // 9. ChainConfiguration, ProviderConfiguration, RateFeedLog
  `CREATE TABLE IF NOT EXISTS "ChainConfiguration" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "chainId" TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    type TEXT NOT NULL,
    "rpcUrl" TEXT NOT NULL,
    "tokenContractAddress" TEXT NOT NULL,
    "confirmationThreshold" INTEGER NOT NULL DEFAULT 12,
    enabled BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS "ProviderConfiguration" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    provider TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT true,
    priority INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS "RateFeedLog" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    source TEXT NOT NULL,
    "bidRate" DOUBLE PRECISION NOT NULL,
    "askRate" DOUBLE PRECISION NOT NULL,
    "blendedRate" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,

  // 10. ProcessedSignature & ProcessedWebhook
  `CREATE TABLE IF NOT EXISTS "ProcessedSignature" (
    signature TEXT PRIMARY KEY,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE TABLE IF NOT EXISTS "ProcessedWebhook" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    provider TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL UNIQUE,
    "eventType" TEXT,
    payload TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "ProcessedWebhook_provider_eventId_key" ON "ProcessedWebhook" (provider, "eventId")`,
  `CREATE INDEX IF NOT EXISTS "ProcessedWebhook_provider_createdAt_idx" ON "ProcessedWebhook" (provider, "createdAt")`,

  // 11. WorkerHeartbeat, SpendLimitWindow, SpendLimitEntry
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

  // 12. ReconciliationSnapshot, AdminAuditLog, OperatorAlert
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
  `WITH ranked_alerts AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY type, reference ORDER BY "updatedAt" DESC, "createdAt" DESC, id DESC) AS rn
    FROM "OperatorAlert"
    WHERE reference IS NOT NULL
  )
  DELETE FROM "OperatorAlert" oa
  USING ranked_alerts ra
  WHERE oa.id = ra.id AND ra.rn > 1`,
  `CREATE INDEX IF NOT EXISTS "OperatorAlert_status_severity_createdAt_idx" ON "OperatorAlert" (status, severity, "createdAt")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OperatorAlert_type_reference_key" ON "OperatorAlert" (type, reference)`,
  `CREATE INDEX IF NOT EXISTS "OperatorAlert_type_reference_idx" ON "OperatorAlert" (type, reference)`,

  // 13. AppConfig, GasDrip, Referrals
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

  // 14. Transfer & TransferMetadata
  `CREATE TABLE IF NOT EXISTS "Transfer" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    "walletId" TEXT NOT NULL,
    asset TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    status TEXT NOT NULL DEFAULT 'processing',
    provider TEXT NOT NULL DEFAULT 'privy',
    "txHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "Transfer_userId_createdAt_idx" ON "Transfer" ("userId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Transfer_walletId_createdAt_idx" ON "Transfer" ("walletId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "Transfer_status_createdAt_idx" ON "Transfer" (status, "createdAt")`,

  `CREATE TABLE IF NOT EXISTS "TransferMetadata" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE,
    "signingProvider" TEXT NOT NULL,
    "walletId" TEXT NOT NULL,
    asset TEXT NOT NULL,
    "toAddress" TEXT NOT NULL,
    amount DOUBLE PRECISION NOT NULL,
    duration DOUBLE PRECISION NOT NULL,
    type TEXT,
    fee DOUBLE PRECISION NOT NULL,
    "txHash" TEXT,
    status TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "TransferMetadata_userId_walletId_asset_toAddress_amount_status_key" ON "TransferMetadata" ("userId", "walletId", asset, "toAddress", amount, status)`,
  `CREATE INDEX IF NOT EXISTS "TransferMetadata_createdAt_idx" ON "TransferMetadata" ("createdAt")`,

  // 15. Careers: CareerPosition & CareerApplication
  `CREATE TABLE IF NOT EXISTS "CareerPosition" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    title TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT 'Engineering',
    location TEXT NOT NULL DEFAULT 'Remote (Nigeria / Global)',
    "employmentType" TEXT NOT NULL DEFAULT 'Full-time',
    compensation TEXT,
    description TEXT NOT NULL,
    requirements TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN',
    "createdBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "CareerPosition_status_createdAt_idx" ON "CareerPosition" (status, "createdAt")`,

  `CREATE TABLE IF NOT EXISTS "CareerApplication" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "positionId" TEXT REFERENCES "CareerPosition"(id) ON DELETE SET NULL,
    "fullName" TEXT NOT NULL,
    email TEXT NOT NULL,
    "roleFocus" TEXT,
    "portfolioUrl" TEXT,
    message TEXT,
    status TEXT NOT NULL DEFAULT 'NEW',
    "adminNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "CareerApplication_status_createdAt_idx" ON "CareerApplication" (status, "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "CareerApplication_positionId_createdAt_idx" ON "CareerApplication" ("positionId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "CareerApplication_email_idx" ON "CareerApplication" (email)`,

  // 16. Support Desk: SupportTicket & SupportMessage
  `CREATE TABLE IF NOT EXISTS "SupportTicket" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticketNumber" TEXT NOT NULL UNIQUE,
    "userId" TEXT REFERENCES "User"(id) ON DELETE SET NULL,
    "fullName" TEXT NOT NULL,
    email TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'TRANSACTION_ISSUE',
    subject TEXT NOT NULL,
    "transactionRef" TEXT,
    status TEXT NOT NULL DEFAULT 'OPEN',
    priority TEXT NOT NULL DEFAULT 'NORMAL',
    source TEXT NOT NULL DEFAULT 'APP',
    "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "SupportTicket_status_lastMessageAt_idx" ON "SupportTicket" (status, "lastMessageAt")`,
  `CREATE INDEX IF NOT EXISTS "SupportTicket_userId_createdAt_idx" ON "SupportTicket" ("userId", "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "SupportTicket_transactionRef_idx" ON "SupportTicket" ("transactionRef")`,

  `CREATE TABLE IF NOT EXISTS "SupportMessage" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    "ticketId" TEXT NOT NULL REFERENCES "SupportTicket"(id) ON DELETE CASCADE,
    "senderType" TEXT NOT NULL,
    "senderId" TEXT,
    "senderName" TEXT NOT NULL,
    body TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "SupportMessage_ticketId_createdAt_idx" ON "SupportMessage" ("ticketId", "createdAt")`,

  // 17. Early Access Waitlist
  `CREATE TABLE IF NOT EXISTS "EarlyAccessSignup" (
    id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
    email TEXT NOT NULL UNIQUE,
    "fullName" TEXT,
    platform TEXT NOT NULL DEFAULT 'ANDROID',
    source TEXT NOT NULL DEFAULT 'WEB',
    status TEXT NOT NULL DEFAULT 'WAITLISTED',
    notes TEXT,
    "lastEmailedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE INDEX IF NOT EXISTS "EarlyAccessSignup_status_createdAt_idx" ON "EarlyAccessSignup" (status, "createdAt")`,
  `CREATE INDEX IF NOT EXISTS "EarlyAccessSignup_platform_createdAt_idx" ON "EarlyAccessSignup" (platform, "createdAt")`
];

export async function ensureRuntimeSchema(
  prisma: PrismaClient,
  log?: { info: (msg: string) => void; warn: (msg: string) => void }
): Promise<boolean> {
  const logger = log ?? {
    info: (msg: string) => console.log(msg),
    warn: (msg: string) => console.warn(msg)
  };

  try {
    await prisma.$connect();
  } catch (err: any) {
    logger.warn(`[Startup] Runtime schema bootstrap skipped (database unreachable): ${err?.message || err}`);
    return false;
  }

  let failures = 0;
  for (const statement of RUNTIME_SCHEMA_STATEMENTS) {
    try {
      await prisma.$executeRawUnsafe(statement);
    } catch (err: any) {
      failures += 1;
      logger.warn(`[Startup] Runtime schema statement warning: ${err?.message || err}`);
    }
  }

  logger.info(
    failures === 0
      ? '[Startup] Runtime schema bootstrap complete'
      : `[Startup] Runtime schema bootstrap complete with ${failures} warning(s)`
  );

  return failures === 0;
}
