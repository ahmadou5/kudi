import { KYCStatus, KYCTier, CryptoWithdrawal, WithdrawalStatus, MultiCurrencyBalances, WalletAssetCode } from '@kudi/types';
import { prisma } from '@kudi/database';
import { hashPin, hashPinAsync } from '../utils/hash';
import { sendPushNotification } from '../lib/notifications';

export interface UserRecord {
  id: string;
  privyUserId?: string;
  phoneNumber?: string;
  email?: string;
  fullName?: string;
  firstName?: string;
  lastName?: string;
  username?: string;
  dob?: string;
  avatarUrl?: string;
  profileCompleted?: boolean;
  role?: string;
  passwordHash?: string;
  status?: string;
  pinHash?: string;
  expoPushToken?: string;
  kycStatus: KYCStatus;
  kycTier: KYCTier;
  kycMethod?: string;
  kycRejectionReason?: string | null;
  wallets?: Array<{ chain: string; address: string; privyWalletId?: string; metadata?: Record<string, any> }>;
}

export interface TransactionRecord {
  fromUserId: string;
  toUserId: string;
  amount: string | number;
  currency: string;
  reference: string;
  timestamp?: string;
  metadata?: Record<string, any>;
}

export interface VirtualAccountRecord {
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankCode: string;
  currency: string;
  provider: string;
  routingNumber?: string;
  iban?: string;
  sortCode?: string;
  bicSwift?: string;
  bic?: string;
  bankAddress?: string;
  railLabel?: string;
  metadata?: Record<string, any> | null;
}

export interface NotificationRecord {
  id: string;
  userId: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
  data?: Record<string, any>;
}

const USDC_LEDGER_TYPES = [
  'DEPOSIT_CREDIT',
  'SPEND_DEBIT',
  'SPEND_REVERSAL',
  'FEE_DEBIT',
  'CRYPTO_SEND_DEBIT',
  'CRYPTO_SEND_REVERSAL',
  'CASHOUT_CRYPTO',
  'USDC_DEBIT',
  'USDC_CREDIT',
  'FX_CONVERT',
];

function roundAssetAmount(amount: number, asset: WalletAssetCode): number {
  const factor = asset === 'USDC' ? 1e6 : 100;
  return Math.round(amount * factor) / factor;
}

function parseJsonSafe(raw?: string | null): Record<string, any> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function mapDbVirtualAccount(va: any): VirtualAccountRecord {
  const meta = parseJsonSafe(va.metadata);
  return {
    accountNumber: va.accountNumber,
    accountName: va.accountName,
    bankName: va.bankName,
    bankCode: va.bankCode,
    currency: va.currency,
    provider: va.provider,
    ...(va.routingNumber ? { routingNumber: va.routingNumber } : {}),
    ...(va.iban ? { iban: va.iban } : {}),
    ...(va.sortCode ? { sortCode: va.sortCode } : {}),
    ...(va.bicSwift ? { bicSwift: va.bicSwift, bic: va.bicSwift } : {}),
    ...(va.bankAddress ? { bankAddress: va.bankAddress } : {}),
    ...(typeof meta?.railLabel === 'string' ? { railLabel: meta.railLabel } : {}),
    ...(meta ? { metadata: meta } : {}),
  };
}

/**
 * LedgerService — Production Ready Ledger Engine
 *
 * 100% Prisma PostgreSQL Native with atomic row-locked balance mutations.
 */
export class LedgerService {
  private async createLedgerEntry(
    params: {
      userId: string;
      type: string;
      amountUSDC: number;
      resultingBalanceUSDC: number;
      referenceId: string;
      metadata?: string | null;
    },
    client: Pick<typeof prisma, '$executeRaw'> = prisma
  ): Promise<void> {
    const { userId, type, amountUSDC, resultingBalanceUSDC, referenceId, metadata } = params;
    try {
      await client.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${userId},
          ${type},
          ${amountUSDC},
          ${resultingBalanceUSDC},
          ${referenceId},
          ${metadata ?? null},
          NOW()
        )
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;
    } catch (err: any) {
      if (err?.code === 'P2002') return;
      console.error('[LedgerService] DB ledger entry creation error:', err?.message || err);
    }
  }

  private async persistWithdrawal(withdrawal: CryptoWithdrawal): Promise<void> {
    try {
      await prisma.$executeRaw`
        INSERT INTO "Withdrawal" (id, reference, "userId", "amountUSDC", "feeUSDC", "toAddress", chain, status, "txHash", "blockNumber", "failureReason", "createdAt", "updatedAt")
        VALUES (
          ${withdrawal.id},
          ${withdrawal.reference},
          ${withdrawal.userId},
          ${withdrawal.amountUSDC},
          ${withdrawal.feeUSDC ?? 0.01},
          ${withdrawal.toAddress},
          ${withdrawal.chain},
          ${withdrawal.status},
          ${withdrawal.txHash ?? null},
          ${withdrawal.blockNumber ?? null},
          ${withdrawal.failureReason ?? null},
          ${new Date(withdrawal.createdAt)},
          ${new Date(withdrawal.updatedAt)}
        )
        ON CONFLICT (reference) DO UPDATE SET
          status = EXCLUDED.status,
          "txHash" = EXCLUDED."txHash",
          "blockNumber" = EXCLUDED."blockNumber",
          "failureReason" = EXCLUDED."failureReason",
          "updatedAt" = NOW()
      `;
    } catch (err: any) {
      console.warn('[LedgerService] DB withdrawal persistence warning:', err?.message || err);
    }
  }

  private rowToWithdrawal(row: any): CryptoWithdrawal {
    return {
      id: row.id,
      reference: row.reference,
      userId: row.userId,
      amountUSDC: Number(row.amountUSDC),
      feeUSDC: row.feeUSDC === null || row.feeUSDC === undefined ? undefined : Number(row.feeUSDC),
      toAddress: row.toAddress,
      chain: row.chain,
      txHash: row.txHash || undefined,
      blockNumber: row.blockNumber === null || row.blockNumber === undefined ? undefined : Number(row.blockNumber),
      status: row.status as WithdrawalStatus,
      failureReason: row.failureReason || undefined,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString()
    };
  }

  private users: Map<string, UserRecord> = new Map();
  private ledger: Map<string, number> = new Map();
  private spends: Map<string, any> = new Map();
  private transactions: Map<string, TransactionRecord> = new Map();
  private virtualAccounts: Map<string, VirtualAccountRecord[]> = new Map();
  private notifications: Map<string, NotificationRecord[]> = new Map();
  private processedSignatures: Set<string> = new Set();
  private withdrawals: Map<string, CryptoWithdrawal> = new Map();

  constructor() {
    this.syncFromDatabase().catch(err =>
      console.warn('[LedgerService] Initial Neon DB sync warning:', err?.message || err)
    );
  }

  private hydrateDbUser(dbUser: any): UserRecord {
    const userRec: UserRecord = {
      id: dbUser.id,
      privyUserId: dbUser.privyUserId || undefined,
      phoneNumber: dbUser.phoneNumber || undefined,
      email: dbUser.email || undefined,
      fullName: dbUser.fullName || undefined,
      username: dbUser.username || undefined,
      avatarUrl: dbUser.avatarUrl || undefined,
      role: dbUser.role || 'USER',
      passwordHash: dbUser.passwordHash || undefined,
      status: dbUser.status || 'ACTIVE',
      pinHash: dbUser.pinHash || undefined,
      expoPushToken: dbUser.expoPushToken || undefined,
      kycStatus: dbUser.kycStatus as KYCStatus,
      kycTier: dbUser.kycTier as KYCTier,
      kycMethod: dbUser.kycMethod || undefined,
      kycRejectionReason: dbUser.kycRejectionReason ?? null,
      wallets: (dbUser.wallets || []).map((w: any) => ({
        chain: w.chain,
        address: w.address,
        ...(w.privyWalletId ? { privyWalletId: w.privyWalletId } : {}),
        metadata: {
          ...(w.privyWalletId ? { privyWalletId: w.privyWalletId } : {}),
          ...(w.custodyType ? { custodyType: w.custodyType } : {}),
          ...(parseJsonSafe(w.metadata) || {})
        }
      }))
    };

    this.users.set(dbUser.id, userRec);

    if (Array.isArray(dbUser.virtualAccounts) && dbUser.virtualAccounts.length > 0) {
      this.virtualAccounts.set(dbUser.id, dbUser.virtualAccounts.map(mapDbVirtualAccount));
    }

    if (Array.isArray(dbUser.balanceAccounts)) {
      const usdcAcct = dbUser.balanceAccounts.find((b: any) => String(b.asset || '').toUpperCase() === 'USDC');
      if (usdcAcct) {
        this.ledger.set(dbUser.id, Number(usdcAcct.availableUSDC || 0));
      }
    }

    return userRec;
  }

  /**
   * Syncs state directly from PostgreSQL Database on startup.
   */
  public async syncFromDatabase(): Promise<void> {
    try {
      const dbUsers = await prisma.user.findMany({
        where: { status: { not: 'DELETED' } },
        include: { wallets: true, virtualAccounts: true, balanceAccounts: true }
      });

      for (const u of dbUsers) {
        this.hydrateDbUser(u);

        const hasUsdcAccount = u.balanceAccounts?.some((b) => String(b.asset).toUpperCase() === 'USDC');
        if (!hasUsdcAccount) {
          const fallbackBal = await this.latestLedgerBalance(u.id).catch(() => 0);
          this.ledger.set(u.id, fallbackBal);
        }
      }

      const sigs = await prisma.processedSignature.findMany();
      sigs.forEach(s => this.processedSignatures.add(s.signature));

      const notifs = await prisma.notification.findMany({
        orderBy: { createdAt: 'desc' },
        take: 1000
      });
      this.notifications.clear();
      for (const n of notifs) {
        const list = this.notifications.get(n.userId) || [];
        list.push({
          id: n.id,
          userId: n.userId,
          title: n.title,
          body: n.body,
          type: n.type,
          read: n.read,
          createdAt: n.createdAt.toISOString(),
          data: parseJsonSafe(n.data) || undefined
        });
        this.notifications.set(n.userId, list);
      }

      console.log(`[LedgerService] Synced ${dbUsers.length} user(s) & ${sigs.length} signature(s) from DB.`);
    } catch (err: any) {
      console.warn('[LedgerService] Warning syncing from DB:', err?.message || err);
    }
  }

  /**
   * Always fetches fresh user state from Postgres and updates in-memory cache.
   */
  public async refreshUserCache(userId: string): Promise<UserRecord | undefined> {
    try {
      const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        include: { wallets: true, virtualAccounts: true, balanceAccounts: true }
      });
      if (!dbUser || dbUser.status === 'DELETED') {
        this.users.delete(userId);
        return undefined;
      }
      return this.hydrateDbUser(dbUser);
    } catch (err: any) {
      console.warn(`[LedgerService] refreshUserCache warning for ${userId}:`, err?.message || err);
      return this.users.get(userId);
    }
  }

  /**
   * DB-backed user lookup: checks in-memory cache first, falls back to Postgres.
   */
  public async getUserAsync(userId: string): Promise<UserRecord | undefined> {
    const cached = this.users.get(userId);
    if (cached) return cached;
    return this.refreshUserCache(userId);
  }

  public async syncUserToDb(user: UserRecord, throwOnError = false): Promise<boolean> {
    try {
      await prisma.user.upsert({
        where: { id: user.id },
        update: {
          email: user.email || undefined,
          privyUserId: user.privyUserId || undefined,
          phoneNumber: user.phoneNumber || undefined,
          fullName: user.fullName || undefined,
          username: user.username || undefined,
          avatarUrl: user.avatarUrl || undefined,
          role: user.role || undefined,
          passwordHash: user.passwordHash || undefined,
          status: user.status || undefined,
          pinHash: user.pinHash || undefined,
          expoPushToken: user.expoPushToken || undefined,
          kycStatus: user.kycStatus,
          kycTier: user.kycTier,
          kycMethod: user.kycMethod || undefined,
          ...(user.kycRejectionReason !== undefined ? { kycRejectionReason: user.kycRejectionReason } : {})
        },
        create: {
          id: user.id,
          email: user.email || undefined,
          privyUserId: user.privyUserId || undefined,
          phoneNumber: user.phoneNumber || undefined,
          fullName: user.fullName || undefined,
          username: user.username || undefined,
          avatarUrl: user.avatarUrl || undefined,
          role: user.role || 'USER',
          passwordHash: user.passwordHash || undefined,
          status: user.status || 'ACTIVE',
          pinHash: user.pinHash || undefined,
          expoPushToken: user.expoPushToken || undefined,
          kycStatus: user.kycStatus || 'NOT_STARTED',
          kycTier: user.kycTier || 'UNVERIFIED',
          kycMethod: user.kycMethod || undefined,
          kycRejectionReason: user.kycRejectionReason ?? null
        }
      });
      return true;
    } catch (err: any) {
      console.warn(`[LedgerService] Sync user ${user.id} to DB error:`, err?.message);
      if (throwOnError) throw err;
      return false;
    }
  }

  public async syncWalletToDb(
    userId: string,
    wallet: { chain: string; address: string; tokenAddress?: string; privyWalletId?: string; metadata?: Record<string, any> }
  ): Promise<void> {
    if (!wallet.address) return;
    try {
      const user = this.users.get(userId);
      if (user) {
        await this.syncUserToDb(user);
      }

      const rawPrivyWalletId =
        wallet.privyWalletId ||
        (typeof wallet.metadata?.privyWalletId === 'string' ? wallet.metadata.privyWalletId : null);
      const privyWalletId = rawPrivyWalletId || null;
      const custodyType = privyWalletId
        ? 'SERVER_CUSTODY'
        : (typeof wallet.metadata?.custodyType === 'string' && wallet.metadata.custodyType) || 'SELF_CUSTODY';
      const metadata = wallet.metadata ? JSON.stringify(wallet.metadata) : null;

      await prisma.$executeRaw`
        INSERT INTO "Wallet" (id, "userId", chain, address, "tokenAddress", "privyWalletId", "custodyType", metadata, "createdAt")
        VALUES (gen_random_uuid(), ${userId}, ${wallet.chain}, ${wallet.address}, ${wallet.tokenAddress || null}, ${privyWalletId}, ${custodyType}, ${metadata}, NOW())
        ON CONFLICT (address) DO UPDATE SET
          "userId" = EXCLUDED."userId",
          chain = EXCLUDED.chain,
          "tokenAddress" = EXCLUDED."tokenAddress",
          "privyWalletId" = COALESCE(EXCLUDED."privyWalletId", "Wallet"."privyWalletId"),
          "custodyType" = CASE WHEN COALESCE(EXCLUDED."privyWalletId", "Wallet"."privyWalletId") IS NOT NULL THEN 'SERVER_CUSTODY' ELSE EXCLUDED."custodyType" END,
          metadata = COALESCE(EXCLUDED.metadata, "Wallet".metadata)
      `;
    } catch (err: any) {
      console.warn(`[LedgerService] Sync wallet ${wallet.address} to DB error:`, err?.message);
    }
  }

  public registerUser(userId: string, phoneNumber?: string, email?: string, privyUserId?: string): UserRecord {
    const cleanEmail = email?.trim().toLowerCase();
    const cleanPhone = phoneNumber?.trim();
    const cleanPrivy = privyUserId?.trim();

    const existing = this.users.get(userId) || this.findUserByPrivyOrEmail(cleanPrivy, cleanEmail, cleanPhone);
    if (existing) {
      if (cleanEmail && !existing.email) existing.email = cleanEmail;
      if (cleanPrivy && !existing.privyUserId) existing.privyUserId = cleanPrivy;
      if (cleanPhone && !existing.phoneNumber) existing.phoneNumber = cleanPhone;
      this.users.set(existing.id, existing);
      void this.syncUserToDb(existing);
      return existing;
    }

    const user: UserRecord = {
      id: userId,
      privyUserId: cleanPrivy,
      phoneNumber: cleanPhone,
      email: cleanEmail,
      role: 'USER',
      status: 'ACTIVE',
      kycStatus: KYCStatus.NOT_STARTED,
      kycTier: KYCTier.UNVERIFIED,
      wallets: []
    };
    this.users.set(userId, user);
    this.ledger.set(userId, 0.0);
    this.virtualAccounts.set(userId, []);

    void this.syncUserToDb(user);
    return user;
  }

  public getUser(userId: string): UserRecord | undefined {
    return this.users.get(userId);
  }

  public findUserByPrivyOrEmail(privyUserId?: string, email?: string, phoneNumber?: string): UserRecord | undefined {
    const cleanPrivy = privyUserId ? privyUserId.trim().toLowerCase() : undefined;
    const cleanEmail = email ? email.trim().toLowerCase() : undefined;
    const cleanPhone = phoneNumber ? phoneNumber.trim() : undefined;

    for (const user of this.users.values()) {
      if (user.status === 'DELETED') continue;
      if (cleanPrivy && user.privyUserId && user.privyUserId.trim().toLowerCase() === cleanPrivy) {
        return user;
      }
      if (cleanEmail && user.email && user.email.trim().toLowerCase() === cleanEmail) {
        return user;
      }
      if (cleanPhone && user.phoneNumber && user.phoneNumber.trim() === cleanPhone) {
        return user;
      }
    }
    return undefined;
  }

  public async findOrFetchUserByIdentifier(
    privyUserId?: string,
    email?: string,
    phoneNumber?: string
  ): Promise<UserRecord | undefined> {
    const inMemory = this.findUserByPrivyOrEmail(privyUserId, email, phoneNumber);
    if (inMemory) return inMemory;

    try {
      const cleanEmail = email?.trim().toLowerCase();
      const cleanPrivy = privyUserId?.trim();
      const cleanPhone = phoneNumber?.trim();

      const orFilters: any[] = [];
      if (cleanPrivy) orFilters.push({ privyUserId: cleanPrivy });
      if (cleanEmail) orFilters.push({ email: cleanEmail });
      if (cleanPhone) orFilters.push({ phoneNumber: cleanPhone });

      if (orFilters.length === 0) return undefined;

      const dbUser = await prisma.user.findFirst({
        where: {
          status: { not: 'DELETED' },
          OR: orFilters,
        },
        include: { wallets: true, virtualAccounts: true, balanceAccounts: true }
      });

      if (!dbUser) return undefined;

      const hydrated = this.hydrateDbUser(dbUser);
      const hasUsdcAccount = dbUser.balanceAccounts?.some((b) => String(b.asset).toUpperCase() === 'USDC');
      if (!hasUsdcAccount) {
        const fallbackBal = await this.latestLedgerBalance(dbUser.id).catch(() => 0);
        this.ledger.set(dbUser.id, fallbackBal);
      }

      return hydrated;
    } catch (err: any) {
      console.warn('[LedgerService] DB fallback lookup error:', err?.message || err);
      return undefined;
    }
  }

  /**
   * Look up a recipient by handle (userId, @username, email, or phoneNumber).
   * Strictly DB-backed — NEVER auto-creates ghost users.
   */
  public async findUserByHandleAsync(handle: string): Promise<UserRecord | undefined> {
    const trimmed = String(handle || '').trim();
    if (!trimmed) return undefined;
    const normalizedHandle = trimmed.startsWith('@') ? trimmed.slice(1).trim() : trimmed;
    const lower = normalizedHandle.toLowerCase();

    const byId = await this.getUserAsync(normalizedHandle);
    if (byId && byId.status !== 'DELETED') return byId;

    const byContact = await this.findOrFetchUserByIdentifier(undefined, lower, normalizedHandle);
    if (byContact && byContact.status !== 'DELETED') return byContact;

    try {
      const dbUser = await prisma.user.findFirst({
        where: {
          status: { not: 'DELETED' },
          OR: [
            { username: { equals: normalizedHandle, mode: 'insensitive' } },
            { email: { equals: lower, mode: 'insensitive' } },
            { phoneNumber: normalizedHandle },
          ],
        },
        include: { wallets: true, virtualAccounts: true, balanceAccounts: true },
      });
      if (!dbUser) return undefined;
      return this.hydrateDbUser(dbUser);
    } catch (err: any) {
      console.warn('[LedgerService] findUserByHandleAsync error:', err?.message || err);
      return undefined;
    }
  }

  public updateUserKYC(
    userId: string,
    status: KYCStatus,
    tier: KYCTier,
    kycMethod?: string,
    kycRejectionReason?: string | null
  ): void {
    const user = this.users.get(userId) || { id: userId, kycStatus: status, kycTier: tier, kycMethod };
    user.kycStatus = status;
    user.kycTier = tier;
    if (kycMethod) user.kycMethod = kycMethod;
    if (kycRejectionReason !== undefined) user.kycRejectionReason = kycRejectionReason;
    this.users.set(userId, user);
    void this.syncUserToDb(user);
  }

  public setUserPin(userId: string, pin: string): void {
    const user = this.users.get(userId) || { id: userId, kycStatus: KYCStatus.NOT_STARTED, kycTier: KYCTier.UNVERIFIED };
    user.pinHash = hashPin(pin);
    this.users.set(userId, user);
    void this.syncUserToDb(user);
  }

  public async setUserPinAsync(userId: string, pin: string): Promise<void> {
    const user =
      (await this.getUserAsync(userId)) || {
        id: userId,
        kycStatus: KYCStatus.NOT_STARTED,
        kycTier: KYCTier.UNVERIFIED,
      };
    user.pinHash = await hashPinAsync(pin);
    this.users.set(userId, user);
    await this.syncUserToDb(user, true);
  }

  public updateUserProfile(
    userId: string,
    data: { fullName?: string; firstName?: string; lastName?: string; username?: string; dob?: string; avatarUrl?: string; profileCompleted?: boolean }
  ): UserRecord {
    const user = this.users.get(userId) || { id: userId, kycStatus: KYCStatus.NOT_STARTED, kycTier: KYCTier.UNVERIFIED };
    if (data.fullName !== undefined) user.fullName = data.fullName;
    if (data.firstName !== undefined) user.firstName = data.firstName;
    if (data.lastName !== undefined) user.lastName = data.lastName;
    if (data.username !== undefined) user.username = data.username;
    if (data.dob !== undefined) user.dob = data.dob;
    if (data.avatarUrl !== undefined) user.avatarUrl = data.avatarUrl;
    if (data.profileCompleted !== undefined) user.profileCompleted = data.profileCompleted;
    if (!user.fullName && user.firstName && user.lastName) {
      user.fullName = `${user.firstName} ${user.lastName}`;
    }
    this.users.set(userId, user);
    void this.syncUserToDb(user);
    return user;
  }

  /**
   * Soft-deletes a user account while preserving immutable financial ledger,
   * deposit, withdrawal, and spend audit records for AML/regulatory compliance.
   * Anonymizes PII and purges all in-memory caches.
   */
  public async deleteUser(userId: string): Promise<boolean> {
    this.users.delete(userId);
    this.ledger.delete(userId);
    this.virtualAccounts.delete(userId);
    this.notifications.delete(userId);

    await prisma.user.update({
      where: { id: userId },
      data: {
        status: 'DELETED',
        email: null,
        phoneNumber: null,
        privyUserId: null,
        fullName: 'Deleted User',
        username: null,
        avatarUrl: null,
        pinHash: null,
        passwordHash: null,
        expoPushToken: null,
        kycBvnHash: null,
        kycNinHash: null,
        kycRejectionReason: null,
      },
    });

    console.log(`[LedgerService] Soft-deleted user ${userId} (PII anonymized, financial audit trail preserved).`);
    return true;
  }

  public registerAdminUser(userId: string, email: string, passwordHash?: string, fullName?: string): UserRecord {
    const cleanEmail = email.trim().toLowerCase();
    const existing = this.findUserByPrivyOrEmail(undefined, cleanEmail);
    if (existing) {
      existing.role = 'ADMIN';
      if (passwordHash) existing.passwordHash = passwordHash;
      if (fullName && !existing.fullName) existing.fullName = fullName;
      this.users.set(existing.id, existing);
      void this.syncUserToDb(existing);
      return existing;
    }

    const adminUser: UserRecord = {
      id: userId,
      email: cleanEmail,
      fullName: fullName || cleanEmail.split('@')[0],
      role: 'ADMIN',
      status: 'ACTIVE',
      passwordHash,
      kycStatus: KYCStatus.VERIFIED,
      kycTier: KYCTier.TIER_2,
      wallets: []
    };
    this.users.set(userId, adminUser);
    void this.syncUserToDb(adminUser);
    return adminUser;
  }

  public updateUserRole(userId: string, role: string): UserRecord | undefined {
    const user = this.users.get(userId);
    if (!user) return undefined;
    user.role = role;
    this.users.set(userId, user);
    void this.syncUserToDb(user);
    return user;
  }

  public setUserPassword(userId: string, passwordHash: string): UserRecord | undefined {
    const user = this.users.get(userId);
    if (!user) return undefined;
    user.passwordHash = passwordHash;
    this.users.set(userId, user);
    void this.syncUserToDb(user);
    return user;
  }

  public getBalance(userId: string): number {
    return this.ledger.get(userId) || 0.0;
  }

  public async getBalanceAsync(userId: string): Promise<number> {
    try {
      const rows: any[] = await prisma.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId} AND asset = 'USDC'
        LIMIT 1
      `;
      if (rows.length) {
        const balance = Number(rows[0].availableUSDC);
        this.ledger.set(userId, balance);
        return balance;
      }
      return await this.ensureBalanceAccount(userId);
    } catch (err: any) {
      console.warn('[LedgerService] BalanceAccount read warning:', err?.message || err);
      return this.getBalance(userId);
    }
  }

  public async getMultiCurrencyBalancesAsync(userId: string): Promise<MultiCurrencyBalances> {
    const balances: MultiCurrencyBalances = { USDC: 0, NGN: 0, USD: 0, GBP: 0, EUR: 0 };
    try {
      const rows: Array<{ asset: string; availableUSDC: number }> = await prisma.$queryRaw`
        SELECT asset, "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId}
      `;
      let hasUsdc = false;
      for (const row of rows) {
        const key = String(row.asset || '').toUpperCase() as WalletAssetCode;
        if (key in balances) {
          balances[key] = Number(row.availableUSDC) || 0;
        }
        if (key === 'USDC') hasUsdc = true;
      }
      if (!hasUsdc) {
        balances.USDC = await this.ensureBalanceAccount(userId);
      }
      this.ledger.set(userId, balances.USDC);
    } catch (err: any) {
      console.warn('[LedgerService] Multi-currency balance read warning:', err?.message || err);
      balances.USDC = this.getBalance(userId);
    }
    return balances;
  }

  public async getAssetBalanceAsync(userId: string, asset: WalletAssetCode): Promise<number> {
    if (asset === 'USDC') return this.getBalanceAsync(userId);
    const all = await this.getMultiCurrencyBalancesAsync(userId);
    return all[asset] || 0;
  }

  private async getTxUsdcBalance(tx: any, userId: string): Promise<number> {
    const usdcRows: any[] = await tx.$queryRaw`
      SELECT "availableUSDC"
      FROM "BalanceAccount"
      WHERE "userId" = ${userId} AND asset = 'USDC'
      LIMIT 1
    `;
    if (usdcRows.length > 0) return Number(usdcRows[0].availableUSDC || 0);
    return this.ledger.get(userId) || 0;
  }

  public async debitAssetAsync(
    userId: string,
    asset: WalletAssetCode,
    amount: number,
    referenceId: string,
    metadata?: Record<string, unknown>
  ): Promise<{ success: boolean; newBalance: number; error?: string }> {
    const cleanAmount = roundAssetAmount(amount, asset);
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      return { success: false, newBalance: 0, error: 'Amount must be greater than zero' };
    }

    const txResult = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${userId}, ${asset}, 0, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const rows: any[] = await tx.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId} AND asset = ${asset}
        FOR UPDATE
      `;
      const current = rows.length ? Number(rows[0].availableUSDC) : 0;
      if (current + 1e-9 < cleanAmount) {
        return { success: false as const, newBalance: current, error: `Insufficient ${asset} balance` };
      }

      const next = Math.max(0, roundAssetAmount(current - cleanAmount, asset));
      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${next}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = ${asset}
      `;

      const resultingUsdcBalance = asset === 'USDC' ? next : await this.getTxUsdcBalance(tx, userId);

      await this.createLedgerEntry(
        {
          userId,
          type: `${asset}_DEBIT`,
          amountUSDC: asset === 'USDC' ? -cleanAmount : 0,
          resultingBalanceUSDC: resultingUsdcBalance,
          referenceId,
          metadata: JSON.stringify({
            asset,
            assetAmount: -cleanAmount,
            resultingAssetBalance: next,
            ...(metadata || {}),
          }),
        },
        tx
      );

      return { success: true as const, newBalance: next, resultingUsdcBalance };
    });

    if (txResult.success && asset === 'USDC') {
      this.ledger.set(userId, txResult.newBalance);
    }

    return txResult.success
      ? { success: true, newBalance: txResult.newBalance }
      : { success: false, newBalance: txResult.newBalance, error: txResult.error };
  }

  public async creditAssetAsync(
    userId: string,
    asset: WalletAssetCode,
    amount: number,
    referenceId: string,
    metadata?: Record<string, unknown>
  ): Promise<number> {
    const cleanAmount = roundAssetAmount(amount, asset);
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
      return this.getAssetBalanceAsync(userId, asset);
    }

    const result = await prisma.$transaction(async (tx) => {
      const entryType = `${asset}_CREDIT`;
      const existingEntry: any[] = await tx.$queryRaw`
        SELECT id FROM "LedgerEntry"
        WHERE type = ${entryType} AND "referenceId" = ${referenceId}
        LIMIT 1
      `;

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${userId}, ${asset}, 0, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const rows: any[] = await tx.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId} AND asset = ${asset}
        FOR UPDATE
      `;
      const current = rows.length ? Number(rows[0].availableUSDC) : 0;

      if (existingEntry.length > 0) {
        return current;
      }

      const next = roundAssetAmount(current + cleanAmount, asset);
      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${next}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = ${asset}
      `;

      const resultingUsdcBalance = asset === 'USDC' ? next : await this.getTxUsdcBalance(tx, userId);

      await this.createLedgerEntry(
        {
          userId,
          type: entryType,
          amountUSDC: asset === 'USDC' ? cleanAmount : 0,
          resultingBalanceUSDC: resultingUsdcBalance,
          referenceId,
          metadata: JSON.stringify({
            asset,
            assetAmount: cleanAmount,
            resultingAssetBalance: next,
            ...(metadata || {}),
          }),
        },
        tx
      );

      return next;
    });

    if (asset === 'USDC') {
      this.ledger.set(userId, result);
    }
    return result;
  }

  public async convertCurrencyAsync(params: {
    userId: string;
    fromAsset: WalletAssetCode;
    toAsset: WalletAssetCode;
    fromAmount: number;
    toAmount: number;
    rate: number;
    reference: string;
  }): Promise<{ success: boolean; balances?: MultiCurrencyBalances; error?: string }> {
    const { userId, fromAsset, toAsset, rate, reference } = params;
    const cleanFrom = roundAssetAmount(params.fromAmount, fromAsset);
    const cleanTo = roundAssetAmount(params.toAmount, toAsset);
    if (!(cleanFrom > 0) || !(cleanTo > 0)) {
      return { success: false, error: 'Conversion amount must be greater than zero' };
    }
    if (fromAsset === toAsset) {
      return { success: false, error: 'Source and destination currencies must differ' };
    }

    const result = await prisma.$transaction(async (tx) => {
      // Lock BalanceAccount rows in deterministic asset order to prevent deadlocks
      const orderedAssets = [fromAsset, toAsset].sort();
      for (const a of orderedAssets) {
        await tx.$executeRaw`
          INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${userId}, ${a}, 0, 0, 0, NOW(), NOW())
          ON CONFLICT ("userId", asset) DO NOTHING
        `;
      }

      const lockedRows: Array<{ asset: string; availableUSDC: number }> = await tx.$queryRaw`
        SELECT asset, "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId} AND asset IN (${orderedAssets[0]}, ${orderedAssets[1]})
        ORDER BY asset ASC
        FOR UPDATE
      `;

      const byAsset = new Map(lockedRows.map((r) => [String(r.asset).toUpperCase(), Number(r.availableUSDC || 0)]));
      const srcBal = byAsset.get(fromAsset) ?? 0;
      if (srcBal + 1e-9 < cleanFrom) {
        return { ok: false as const, error: `Insufficient ${fromAsset} balance` };
      }

      const nextSrc = Math.max(0, roundAssetAmount(srcBal - cleanFrom, fromAsset));
      const dstBal = byAsset.get(toAsset) ?? 0;
      const nextDst = roundAssetAmount(dstBal + cleanTo, toAsset);

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${nextSrc}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = ${fromAsset}
      `;

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${nextDst}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = ${toAsset}
      `;

      const resultingUsdcBalance =
        fromAsset === 'USDC'
          ? nextSrc
          : toAsset === 'USDC'
            ? nextDst
            : await this.getTxUsdcBalance(tx, userId);

      await this.createLedgerEntry(
        {
          userId,
          type: 'FX_CONVERT',
          amountUSDC: fromAsset === 'USDC' ? -cleanFrom : toAsset === 'USDC' ? cleanTo : 0,
          resultingBalanceUSDC: resultingUsdcBalance,
          referenceId: reference,
          metadata: JSON.stringify({
            asset: fromAsset,
            fromAsset,
            toAsset,
            fromAmount: cleanFrom,
            toAmount: cleanTo,
            rate,
            resultingFromBalance: nextSrc,
            resultingToBalance: nextDst,
          }),
        },
        tx
      );

      return { ok: true as const, nextSrc, nextDst, resultingUsdcBalance };
    });

    if (!result.ok) {
      return { success: false, error: result.error };
    }

    this.ledger.set(userId, result.resultingUsdcBalance);
    const balances = await this.getMultiCurrencyBalancesAsync(userId);
    return { success: true, balances };
  }

  public setBalance(userId: string, newBalance: number, persist = true): void {
    const clean = roundAssetAmount(newBalance, 'USDC');
    this.ledger.set(userId, clean);
    if (!persist) return;
    void prisma.$executeRaw`
      INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
      SELECT gen_random_uuid(), id, 'USDC', ${clean}, 0, 1, NOW(), NOW()
      FROM "User"
      WHERE id = ${userId}
      ON CONFLICT ("userId", asset) DO UPDATE SET
        "availableUSDC" = EXCLUDED."availableUSDC",
        version = "BalanceAccount".version + 1,
        "updatedAt" = NOW()
    `.catch((err) =>
      console.warn('[LedgerService] BalanceAccount sync warning:', err?.message || err)
    );
  }

  private async latestLedgerBalance(userId: string): Promise<number> {
    const acctRows: any[] = await prisma.$queryRaw`
      SELECT "availableUSDC"
      FROM "BalanceAccount"
      WHERE "userId" = ${userId} AND asset = 'USDC'
      LIMIT 1
    `;
    if (acctRows.length > 0) {
      return Number(acctRows[0].availableUSDC || 0);
    }

    const rows: any[] = await prisma.$queryRaw`
      SELECT "resultingBalanceUSDC"
      FROM "LedgerEntry"
      WHERE "userId" = ${userId}
        AND type = ANY(${USDC_LEDGER_TYPES})
      ORDER BY "createdAt" DESC
      LIMIT 1
    `;
    return rows.length ? Number(rows[0].resultingBalanceUSDC) : (this.ledger.get(userId) || 0);
  }

  public async ensureBalanceAccount(userId: string, seedBalance?: number): Promise<number> {
    const existing: any[] = await prisma.$queryRaw`
      SELECT "availableUSDC"
      FROM "BalanceAccount"
      WHERE "userId" = ${userId} AND asset = 'USDC'
      LIMIT 1
    `;
    if (existing.length) {
      const balance = Number(existing[0].availableUSDC);
      this.ledger.set(userId, balance);
      return balance;
    }

    const initialBalance = seedBalance ?? (await this.latestLedgerBalance(userId));
    const inserted = await prisma.$executeRaw`
      INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
      SELECT gen_random_uuid(), id, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW()
      FROM "User"
      WHERE id = ${userId}
      ON CONFLICT ("userId", asset) DO NOTHING
    `;
    if (inserted > 0) {
      this.ledger.set(userId, initialBalance);
    }
    return initialBalance;
  }

  public async debitBalanceAtomic(params: {
    userId: string;
    amountUSDC: number;
    reference: string;
    type: string;
    metadata?: Record<string, any>;
    dailyLimit?: { amountNGN: number; limitNGN: number; sourceType?: string; metadata?: Record<string, any> };
  }): Promise<number> {
    const { userId, reference, type, metadata, dailyLimit } = params;
    const amountUSDC = roundAssetAmount(params.amountUSDC, 'USDC');
    if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) {
      throw new Error('Debit amount must be positive');
    }

    const newBalance = await prisma.$transaction(async (tx) => {
      const latestRows: any[] = await tx.$queryRaw`
        SELECT "resultingBalanceUSDC"
        FROM "LedgerEntry"
        WHERE "userId" = ${userId}
          AND type = ANY(${USDC_LEDGER_TYPES})
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
      const initialBalance = latestRows.length ? Number(latestRows[0].resultingBalanceUSDC) : (this.ledger.get(userId) || 0);

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${userId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const rows: any[] = await tx.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId} AND asset = 'USDC'
        FOR UPDATE
      `;
      const current = rows.length ? Number(rows[0].availableUSDC) : 0;
      if (current + 1e-9 < amountUSDC) {
        throw new Error(`INSUFFICIENT_BALANCE:${current}`);
      }

      if (dailyLimit) {
        const amountNGN = Math.max(0, Math.floor(dailyLimit.amountNGN));
        const limitNGN = Math.max(0, Math.floor(dailyLimit.limitNGN));
        await tx.$executeRaw`
          INSERT INTO "SpendLimitWindow" (id, "userId", "spentDate", "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${userId}, date_trunc('day', NOW()), NOW(), NOW())
          ON CONFLICT ("userId", "spentDate") DO UPDATE SET "updatedAt" = "SpendLimitWindow"."updatedAt"
        `;
        await tx.$queryRaw`
          SELECT id
          FROM "SpendLimitWindow"
          WHERE "userId" = ${userId}
            AND "spentDate" = date_trunc('day', NOW())
          FOR UPDATE
        `;

        const spentRows: any[] = await tx.$queryRaw`
          SELECT COALESCE(SUM("amountNGN"), 0) AS "spentTodayNGN"
          FROM "SpendLimitEntry"
          WHERE "userId" = ${userId}
            AND "spentDate" = date_trunc('day', NOW())
            AND status = 'APPLIED'
        `;
        const spentTodayNGN = spentRows.length ? Math.floor(Number(spentRows[0].spentTodayNGN || 0)) : 0;
        if (limitNGN <= 0 || spentTodayNGN + amountNGN > limitNGN) {
          throw new Error(`DAILY_LIMIT_EXCEEDED:${spentTodayNGN}:${limitNGN}:${amountNGN}`);
        }
      }

      const next = Math.max(0, roundAssetAmount(current - amountUSDC, 'USDC'));

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${next}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = 'USDC'
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (gen_random_uuid(), ${userId}, ${type}, ${amountUSDC}, ${next}, ${reference}, ${metadata ? JSON.stringify({ asset: 'USDC', ...metadata }) : null}, NOW())
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      if (dailyLimit) {
        await tx.$executeRaw`
          INSERT INTO "SpendLimitEntry" (
            id, "userId", reference, "sourceType", "amountUSDC", "amountNGN", "limitNGN", "spentDate", status, metadata, "createdAt", "updatedAt"
          ) VALUES (
            gen_random_uuid(),
            ${userId},
            ${reference},
            ${dailyLimit.sourceType || type},
            ${amountUSDC},
            ${Math.max(0, Math.floor(dailyLimit.amountNGN))},
            ${Math.max(0, Math.floor(dailyLimit.limitNGN))},
            date_trunc('day', NOW()),
            'APPLIED',
            ${JSON.stringify(dailyLimit.metadata || metadata || {})},
            NOW(),
            NOW()
          )
          ON CONFLICT (reference) DO NOTHING
        `;
      }

      return next;
    });

    this.ledger.set(userId, newBalance);
    return newBalance;
  }

  /**
   * Executes an inter-app P2P USDC transfer atomically in ONE single DB transaction:
   * locks both BalanceAccount rows in deterministic order, enforces sender daily limit,
   * debits sender, credits recipient, and inserts both LedgerEntry records.
   */
  public async transferBetweenUsersAtomic(params: {
    fromUserId: string;
    toUserId: string;
    amountUSDC: number;
    reference: string;
    toHandle: string;
    exchangeRateNGN: number;
    dailyLimit: { amountNGN: number; limitNGN: number; sourceType?: string };
  }): Promise<{ newSenderBalance: number; newRecipientBalance: number }> {
    const { fromUserId, toUserId, reference, toHandle, exchangeRateNGN, dailyLimit } = params;
    const amountUSDC = roundAssetAmount(params.amountUSDC, 'USDC');
    if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) {
      throw new Error('Transfer amount must be positive');
    }
    if (fromUserId === toUserId) {
      throw new Error('SELF_TRANSFER_BLOCKED');
    }

    const result = await prisma.$transaction(async (tx) => {
      const orderedUsers = [fromUserId, toUserId].sort();
      for (const uid of orderedUsers) {
        await tx.$executeRaw`
          INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${uid}, 'USDC', 0, 0, 0, NOW(), NOW())
          ON CONFLICT ("userId", asset) DO NOTHING
        `;
      }

      const lockedRows: Array<{ userId: string; availableUSDC: number }> = await tx.$queryRaw`
        SELECT "userId", "availableUSDC"
        FROM "BalanceAccount"
        WHERE asset = 'USDC' AND "userId" IN (${orderedUsers[0]}, ${orderedUsers[1]})
        ORDER BY "userId" ASC
        FOR UPDATE
      `;

      const balMap = new Map(lockedRows.map((r) => [r.userId, Number(r.availableUSDC || 0)]));
      const senderBal = balMap.get(fromUserId) ?? 0;
      if (senderBal + 1e-9 < amountUSDC) {
        throw new Error(`INSUFFICIENT_BALANCE:${senderBal}`);
      }

      // Enforce daily limit atomically inside same tx
      const amountNGN = Math.max(0, Math.floor(dailyLimit.amountNGN));
      const limitNGN = Math.max(0, Math.floor(dailyLimit.limitNGN));
      await tx.$executeRaw`
        INSERT INTO "SpendLimitWindow" (id, "userId", "spentDate", "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${fromUserId}, date_trunc('day', NOW()), NOW(), NOW())
        ON CONFLICT ("userId", "spentDate") DO UPDATE SET "updatedAt" = "SpendLimitWindow"."updatedAt"
      `;
      await tx.$queryRaw`
        SELECT id
        FROM "SpendLimitWindow"
        WHERE "userId" = ${fromUserId} AND "spentDate" = date_trunc('day', NOW())
        FOR UPDATE
      `;
      const spentRows: any[] = await tx.$queryRaw`
        SELECT COALESCE(SUM("amountNGN"), 0) AS "spentTodayNGN"
        FROM "SpendLimitEntry"
        WHERE "userId" = ${fromUserId}
          AND "spentDate" = date_trunc('day', NOW())
          AND status = 'APPLIED'
      `;
      const spentTodayNGN = spentRows.length ? Math.floor(Number(spentRows[0].spentTodayNGN || 0)) : 0;
      if (limitNGN <= 0 || spentTodayNGN + amountNGN > limitNGN) {
        throw new Error(`DAILY_LIMIT_EXCEEDED:${spentTodayNGN}:${limitNGN}:${amountNGN}`);
      }

      const nextSenderBal = Math.max(0, roundAssetAmount(senderBal - amountUSDC, 'USDC'));
      const recipientBal = balMap.get(toUserId) ?? 0;
      const nextRecipientBal = roundAssetAmount(recipientBal + amountUSDC, 'USDC');

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${nextSenderBal}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${fromUserId} AND asset = 'USDC'
      `;
      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${nextRecipientBal}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${toUserId} AND asset = 'USDC'
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${fromUserId},
          'SPEND_DEBIT',
          ${amountUSDC},
          ${nextSenderBal},
          ${reference},
          ${JSON.stringify({
            asset: 'USDC',
            type: 'SPEND_INTER_APP',
            title: `Transfer to ${toHandle}`,
            subtitle: 'Kudi Inter-App Transfer',
            toUserId,
            amountNGN,
            exchangeRateNGN,
          })},
          NOW()
        )
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${toUserId},
          'DEPOSIT_CREDIT',
          ${amountUSDC},
          ${nextRecipientBal},
          ${`rec_${reference}`},
          ${JSON.stringify({
            asset: 'USDC',
            type: 'SPEND_INTER_APP_RECEIVED',
            title: 'Inter-App Transfer Received',
            subtitle: 'Kudi Transfer',
            fromUserId,
          })},
          NOW()
        )
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      await tx.$executeRaw`
        INSERT INTO "SpendLimitEntry" (
          id, "userId", reference, "sourceType", "amountUSDC", "amountNGN", "limitNGN", "spentDate", status, metadata, "createdAt", "updatedAt"
        ) VALUES (
          gen_random_uuid(),
          ${fromUserId},
          ${reference},
          ${dailyLimit.sourceType || 'INTER_APP_TRANSFER'},
          ${amountUSDC},
          ${amountNGN},
          ${limitNGN},
          date_trunc('day', NOW()),
          'APPLIED',
          ${JSON.stringify({ toUserId, toHandle })},
          NOW(),
          NOW()
        )
        ON CONFLICT (reference) DO NOTHING
      `;

      return { newSenderBalance: nextSenderBal, newRecipientBalance: nextRecipientBal };
    });

    this.ledger.set(fromUserId, result.newSenderBalance);
    this.ledger.set(toUserId, result.newRecipientBalance);

    // Cache-only in-memory record (DB LedgerEntries already committed atomically above)
    this.transactions.set(reference, {
      fromUserId,
      toUserId,
      amount: amountUSDC.toFixed(2),
      currency: 'USDC',
      reference,
      timestamp: new Date().toISOString(),
      metadata: {
        title: `Transfer to ${toHandle}`,
        subtitle: 'Kudi Inter-App Transfer',
        type: 'SPEND_INTER_APP',
        status: 'CONFIRMED',
      },
    });

    return result;
  }

  public async releaseSpendLimitEntry(reference: string, reason: string): Promise<void> {
    await prisma.$executeRaw`
      UPDATE "SpendLimitEntry"
      SET status = 'RELEASED',
          "releasedAt" = NOW(),
          "releaseReason" = ${reason},
          "updatedAt" = NOW()
      WHERE reference = ${reference}
        AND status = 'APPLIED'
    `;
  }

  public async creditBalanceAtomicDetailed(params: {
    userId: string;
    amountUSDC: number;
    reference: string;
    type: string;
    metadata?: Record<string, any>;
  }): Promise<{ newBalance: number; alreadyProcessed: boolean }> {
    const { userId, reference, type, metadata } = params;
    const amountUSDC = roundAssetAmount(params.amountUSDC, 'USDC');
    if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) {
      throw new Error('Credit amount must be positive');
    }

    const result = await prisma.$transaction(async (tx) => {
      const existingEntry: any[] = await tx.$queryRaw`
        SELECT id FROM "LedgerEntry"
        WHERE type = ${type} AND "referenceId" = ${reference}
        LIMIT 1
      `;

      const latestRows: any[] = await tx.$queryRaw`
        SELECT "resultingBalanceUSDC"
        FROM "LedgerEntry"
        WHERE "userId" = ${userId}
          AND type = ANY(${USDC_LEDGER_TYPES})
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
      const initialBalance = latestRows.length ? Number(latestRows[0].resultingBalanceUSDC) : (this.ledger.get(userId) || 0);

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${userId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const rows: any[] = await tx.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId} AND asset = 'USDC'
        FOR UPDATE
      `;
      const current = rows.length ? Number(rows[0].availableUSDC) : initialBalance;

      if (existingEntry.length > 0) {
        console.log(`[LedgerService] Credit ${type}:${reference} already processed — skipping duplicate credit.`);
        return { newBalance: current, alreadyProcessed: true };
      }

      // Reversal safety check: if this is a reversal, ensure a matching debit exists
      if (type === 'SPEND_REVERSAL' || reference.startsWith('rev_')) {
        const originalRef = reference.replace(/^rev_/, '');
        const strippedCashoutRef = originalRef.replace(/^CASHOUT_/, '');
        const matchingDebit: any[] = await tx.$queryRaw`
          SELECT id FROM "LedgerEntry"
          WHERE type IN ('SPEND_DEBIT', 'CRYPTO_SEND_DEBIT', 'CASHOUT_CRYPTO')
            AND ("referenceId" = ${originalRef} OR "referenceId" = ${strippedCashoutRef})
          LIMIT 1
        `;
        if (matchingDebit.length === 0) {
          console.warn(`[LedgerService] Refusing reversal credit for ${reference}: original debit (${originalRef}) was never recorded.`);
          return { newBalance: current, alreadyProcessed: true };
        }
      }

      const next = roundAssetAmount(current + amountUSDC, 'USDC');

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${next}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = 'USDC'
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (gen_random_uuid(), ${userId}, ${type}, ${amountUSDC}, ${next}, ${reference}, ${metadata ? JSON.stringify({ asset: 'USDC', ...metadata }) : null}, NOW())
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      return { newBalance: next, alreadyProcessed: false };
    });

    this.ledger.set(userId, result.newBalance);
    return result;
  }

  public async creditBalanceAtomic(params: {
    userId: string;
    amountUSDC: number;
    reference: string;
    type: string;
    metadata?: Record<string, any>;
  }): Promise<number> {
    const res = await this.creditBalanceAtomicDetailed(params);
    return res.newBalance;
  }

  public async recordSpend(reference: string, record: any): Promise<void> {
    const normalizedStatus = String(record.status || 'PENDING').trim().toUpperCase();
    const normalizedRecord = {
      ...record,
      status: normalizedStatus,
      feeNGN: Number(record.feeNGN) || 0,
      currency: String(record.currency || 'NGN').toUpperCase(),
    };
    this.spends.set(reference, normalizedRecord);

    try {
      await prisma.spendTransaction.upsert({
        where: { reference },
        update: {
          status: normalizedStatus,
          feeNGN: normalizedRecord.feeNGN,
          currency: normalizedRecord.currency,
          payoutProvider: record.payoutProvider || undefined,
          providerReference: record.providerReference || undefined
        },
        create: {
          userId: record.userId,
          reference,
          amountUSDC: Number(record.amountUSDC) || 0,
          exchangeRateNGN: Number(record.exchangeRateNGN) || 0,
          amountNGN: Number(record.amountNGN) || 0,
          feeNGN: normalizedRecord.feeNGN,
          currency: normalizedRecord.currency,
          recipientBankCode: record.recipientBankCode || '000',
          recipientAccountNumber: record.recipientAccountNumber || '0000000000',
          recipientAccountName: record.recipientAccountName || 'Unknown',
          payoutProvider: record.payoutProvider || 'UNKNOWN',
          providerReference: record.providerReference || null,
          status: normalizedStatus
        }
      });
    } catch (err: any) {
      console.warn('[LedgerService] DB spend transaction record warning:', err?.message);
    }

    // Ensure SPEND_DEBIT is durably persisted in LedgerEntry (ON CONFLICT DO NOTHING if already written by debitBalanceAtomic)
    if (normalizedRecord.currency === 'NGN') {
      const currentBal = this.getBalance(record.userId);
      await this.createLedgerEntry({
        userId: record.userId,
        type: 'SPEND_DEBIT',
        amountUSDC: Number(record.amountUSDC) || 0,
        resultingBalanceUSDC: currentBal,
        referenceId: reference,
        metadata: JSON.stringify({
          asset: 'USDC',
          title: 'Bank Payout',
          subtitle: `${record.recipientAccountName || 'Bank Transfer'} (${record.recipientAccountNumber || ''})`,
          amountNGN: record.amountNGN,
          feeNGN: normalizedRecord.feeNGN,
          exchangeRateNGN: record.exchangeRateNGN,
          recipientBankCode: record.recipientBankCode
        })
      });
    }
  }

  public getSpend(reference: string): any {
    return this.spends.get(reference);
  }

  public async getSpendAsync(reference: string): Promise<any | undefined> {
    const cached = this.spends.get(reference);
    if (cached) return cached;

    try {
      const dbSpend = await prisma.spendTransaction.findUnique({ where: { reference } });
      if (!dbSpend) return undefined;
      const mapped = {
        id: dbSpend.id,
        userId: dbSpend.userId,
        reference: dbSpend.reference,
        amountUSDC: Number(dbSpend.amountUSDC).toFixed(2),
        exchangeRateNGN: Number(dbSpend.exchangeRateNGN),
        amountNGN: Number(dbSpend.amountNGN),
        feeNGN: Number(dbSpend.feeNGN),
        currency: dbSpend.currency || 'NGN',
        recipientBankCode: dbSpend.recipientBankCode,
        recipientAccountNumber: dbSpend.recipientAccountNumber,
        recipientAccountName: dbSpend.recipientAccountName,
        payoutProvider: dbSpend.payoutProvider,
        providerReference: dbSpend.providerReference || undefined,
        status: dbSpend.status,
        failureReason: dbSpend.failureReason || undefined,
        timestamp: dbSpend.createdAt.toISOString(),
      };
      this.spends.set(reference, mapped);
      return mapped;
    } catch (err: any) {
      console.warn('[LedgerService] getSpendAsync DB lookup error:', err?.message || err);
      return undefined;
    }
  }

  public async reverseSpendTransaction(
    reference: string,
    reason: string = 'PAYOUT_FAILED'
  ): Promise<{ reversed: boolean; message: string }> {
    // Atomically transition SpendTransaction status in Postgres BEFORE refunding balance.
    // Eliminates duplicate refunds under concurrent webhooks + reconciler polls.
    let updatedRows: Array<{
      id: string;
      userId: string;
      reference: string;
      amountUSDC: number;
      amountNGN: number;
      currency: string;
    }> = [];

    try {
      updatedRows = await prisma.$queryRaw`
        UPDATE "SpendTransaction"
        SET status = 'REVERSED',
            "failureReason" = ${reason},
            "updatedAt" = NOW()
        WHERE reference = ${reference}
          AND UPPER(status) NOT IN ('REVERSED', 'FAILED')
        RETURNING id, "userId", reference, "amountUSDC", "amountNGN", COALESCE(currency, 'NGN') AS currency
      `;
    } catch (err: any) {
      console.error('[LedgerService] Atomic SpendTransaction reversal update error:', err?.message || err);
      return { reversed: false, message: `Database error reversing ${reference}` };
    }

    if (updatedRows.length === 0) {
      const existing = await prisma.spendTransaction.findUnique({ where: { reference } }).catch(() => null);
      if (!existing) {
        return { reversed: false, message: `Spend transaction ${reference} not found` };
      }
      return {
        reversed: false,
        message: `Spend transaction ${reference} already marked as ${existing.status}`,
      };
    }

    const row = updatedRows[0];
    const cached = this.spends.get(reference);
    if (cached) {
      cached.status = 'REVERSED';
      cached.failureReason = reason;
      this.spends.set(reference, cached);
    }

    await this.releaseSpendLimitEntry(reference, reason);

    const currency = String(row.currency || 'NGN').toUpperCase();
    const amountUSDC = Number(row.amountUSDC) || 0;
    const amountFiat = Number(row.amountNGN) || 0;

    if (['USD', 'GBP', 'EUR'].includes(currency) && amountFiat > 0) {
      await this.creditAssetAsync(
        row.userId,
        currency as WalletAssetCode,
        amountFiat,
        `rev_${reference}`,
        {
          reference,
          reason,
          type: 'SPEND_REVERSAL',
          title: `${currency} Payout Reversal`,
          subtitle: `Restored to ${currency} Balance (${reason})`,
        }
      );

      this.addNotification(
        row.userId,
        'Payout Reversed — Balance Restored',
        `Your payout of ${currency} ${amountFiat.toFixed(2)} was not completed and has been refunded to your ${currency} balance.`,
        'PAYMENT_FAILED',
        { reference, reason, currency, amount: amountFiat }
      );

      void this.getUserPushTokenAsync(row.userId)
        .then((token) => {
          if (!token) return;
          return sendPushNotification(token, 'PAYOUT_REVERSED', {
            reference,
            reason,
            currency,
            amount: amountFiat,
          });
        })
        .catch(() => {});
    } else if (amountUSDC > 0) {
      await this.creditBalanceAtomic({
        userId: row.userId,
        amountUSDC,
        reference: `rev_${reference}`,
        type: 'SPEND_REVERSAL',
        metadata: {
          reference,
          reason,
          type: 'SPEND_REVERSAL',
          title: 'Bank Payout Reversal',
          subtitle: `Restored to Balance (${reason})`
        }
      });

      this.addNotification(
        row.userId,
        'Payout Reversed — Balance Restored',
        `Your payout of ₦${amountFiat || 0} (${amountUSDC.toFixed(2)} USDC) was not completed by the bank and has been refunded to your wallet.`,
        'PAYMENT_FAILED',
        { reference, reason, amountUSDC }
      );

      void this.getUserPushTokenAsync(row.userId)
        .then((token) => {
          if (!token) return;
          return sendPushNotification(token, 'PAYOUT_REVERSED', {
            reference,
            reason,
            amountUSDC,
            amountNGN: amountFiat,
            currency: 'NGN',
          });
        })
        .catch(() => {});
    }

    return { reversed: true, message: `Spend transaction ${reference} reversed and balance refunded` };
  }

  public async confirmSpendTransaction(
    reference: string
  ): Promise<{ updated: boolean }> {
    const spend = this.spends.get(reference);
    if (spend) {
      spend.status = 'SUCCESS';
      this.spends.set(reference, spend);
    }

    try {
      const updatedRows: Array<{
        userId: string;
        amountNGN: number;
        amountUSDC: number;
        currency: string;
        recipientAccountName: string;
      }> = await prisma.$queryRaw`
        UPDATE "SpendTransaction"
        SET status = 'SUCCESS', "updatedAt" = NOW()
        WHERE reference = ${reference}
          AND UPPER(status) NOT IN ('SUCCESS', 'REVERSED')
        RETURNING "userId", "amountNGN", "amountUSDC", COALESCE(currency, 'NGN') AS currency, "recipientAccountName"
      `;

      if (updatedRows.length > 0) {
        const row = updatedRows[0];
        void this.getUserPushTokenAsync(row.userId)
          .then((token) => {
            if (!token) return;
            return sendPushNotification(token, 'SPEND_COMPLETED', {
              reference,
              amountNGN: Number(row.amountNGN || 0),
              amount: Number(row.amountNGN || 0),
              amountUSDC: Number(row.amountUSDC || 0),
              currency: row.currency || 'NGN',
              recipientAccountName: row.recipientAccountName,
            });
          })
          .catch(() => {});
      }
    } catch {
      // Ignored if not found
    }

    return { updated: true };
  }

  public recordTransaction(record: TransactionRecord): TransactionRecord {
    const tx: TransactionRecord = {
      ...record,
      timestamp: record.timestamp || new Date().toISOString()
    };
    this.transactions.set(record.reference, tx);
    return tx;
  }

  public getTransaction(reference: string): TransactionRecord | undefined {
    return this.transactions.get(reference);
  }

  public getUserTransactions(userId: string): TransactionRecord[] {
    const userTxs: TransactionRecord[] = [];
    for (const tx of this.transactions.values()) {
      if (tx.fromUserId === userId || tx.toUserId === userId) {
        userTxs.push(tx);
      }
    }
    return userTxs.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
  }

  public async getUserTransactionsAsync(userId: string): Promise<TransactionRecord[]> {
    const mergedMap = new Map<string, TransactionRecord>();

    for (const tx of this.transactions.values()) {
      if (tx.fromUserId === userId || tx.toUserId === userId) {
        mergedMap.set(tx.reference, tx);
      }
    }

    let dbEntries: Array<{
      referenceId: string;
      type: string;
      amountUSDC: number;
      metadata: string | null;
      createdAt: Date;
    }> = [];

    try {
      dbEntries = await prisma.ledgerEntry.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 100
      });
    } catch {
      try {
        const rawRows: any[] = await prisma.$queryRaw`
          SELECT "referenceId", type::text AS type, "amountUSDC", metadata, "createdAt"
          FROM "LedgerEntry"
          WHERE "userId" = ${userId}
          ORDER BY "createdAt" DESC
          LIMIT 100
        `;
        dbEntries = rawRows.map((r) => ({
          referenceId: r.referenceId,
          type: r.type,
          amountUSDC: Number(r.amountUSDC),
          metadata: r.metadata,
          createdAt: new Date(r.createdAt),
        }));
      } catch (rawErr: any) {
        console.warn('[LedgerService] Warning querying ledger entries from DB:', rawErr?.message || rawErr);
      }
    }

    for (const entry of dbEntries) {
      if (!mergedMap.has(entry.referenceId)) {
        const meta = parseJsonSafe(entry.metadata) || {};

        const type = meta.type || entry.type;
        const isReversal =
          type === 'CRYPTO_SEND_REVERSAL' ||
          type === 'SPEND_REVERSAL' ||
          entry.referenceId.startsWith('rev_');

        if (isReversal) {
          const originalRef = entry.referenceId.replace(/^rev_/, '');
          const original = mergedMap.get(originalRef);
          if (original) {
            original.metadata = { ...original.metadata, status: 'FAILED' };
            mergedMap.set(originalRef, original);
          }
          continue;
        }

        const isDeposit = (type === 'DEPOSIT_CREDIT' || type === 'DEPOSIT' || entry.type.endsWith('_CREDIT')) && !isReversal;
        const isConvert = type === 'FX_CONVERT' || entry.referenceId.startsWith('CONV');
        const isCryptoSend =
          !isConvert &&
          (type === 'CRYPTO_SEND_DEBIT' || type === 'SPEND_ONCHAIN' || entry.referenceId.startsWith('KUDI_ONCHAIN'));

        let title = meta.title;
        let subtitle = meta.subtitle;

        if (isConvert) {
          const fromAsset = String(meta.fromAsset || 'USDC').toUpperCase();
          const toAsset = String(meta.toAsset || 'USD').toUpperCase();
          if (!title) title = `Convert ${fromAsset} → ${toAsset}`;
          if (!subtitle) subtitle = `${fromAsset} → ${toAsset}`;
        } else {
          if (!title) {
            if (isDeposit) title = `${meta.asset || 'USDC'} Deposit`;
            else if (isCryptoSend) title = `Send to ${(meta.chain || 'solana').toUpperCase()}`;
            else title = 'Bank Payout';
          }

          if (!subtitle) {
            if (isDeposit) subtitle = `${(meta.chain || meta.provider || 'solana').toUpperCase()} Network`;
            else if (isCryptoSend && meta.toAddress) subtitle = `${meta.toAddress.slice(0, 6)}...${meta.toAddress.slice(-4)}`;
            else subtitle = 'Bank Transfer';
          }
        }

        const displayCurrency = isConvert
          ? String(meta.toAsset || 'USD').toUpperCase()
          : typeof meta.asset === 'string' && meta.asset !== 'USDC'
            ? meta.asset.toUpperCase()
            : meta.chain === 'monad'
              ? 'AUSD'
              : 'USDC';

        const displayAmount = isConvert && Number.isFinite(Number(meta.toAmount))
          ? Number(meta.toAmount)
          : typeof meta.assetAmount === 'number' && displayCurrency !== 'USDC'
            ? Math.abs(meta.assetAmount)
            : entry.amountUSDC;

        const txRecord: TransactionRecord = {
          fromUserId: isDeposit ? 'CHAIN_DEPOSIT' : userId,
          toUserId: isDeposit ? userId : isConvert ? 'FX_CONVERT' : (meta.toAddress || 'BANK_PAYOUT'),
          amount: displayAmount,
          currency: displayCurrency,
          reference: entry.referenceId,
          timestamp: entry.createdAt.toISOString(),
          metadata: {
            ...meta,
            title,
            subtitle,
            type: isConvert ? 'FX_CONVERT' : type,
            status: isConvert
              ? 'CONFIRMED'
              : (meta.status === 'SUCCESS' ? 'CONFIRMED' : meta.status) ||
                (isCryptoSend ? WithdrawalStatus.PENDING : 'CONFIRMED'),
          }
        };

        mergedMap.set(entry.referenceId, txRecord);
      }
    }

    for (const entry of dbEntries) {
      const meta = parseJsonSafe(entry.metadata) || {};
      const type = meta.type || entry.type;
      const isReversal =
        type === 'CRYPTO_SEND_REVERSAL' ||
        type === 'SPEND_REVERSAL' ||
        entry.referenceId.startsWith('rev_');
      if (isReversal) {
        const originalRef = entry.referenceId.replace(/^rev_/, '');
        const original = mergedMap.get(originalRef);
        if (original) {
          original.metadata = { ...original.metadata, status: 'FAILED' };
          mergedMap.set(originalRef, original);
        }
      }
    }

    try {
      const dbWithdrawals: any[] = await prisma.$queryRaw`
        SELECT reference, status, "txHash"
        FROM "Withdrawal"
        WHERE "userId" = ${userId}
      `;
      for (const w of dbWithdrawals) {
        const tx = mergedMap.get(w.reference);
        if (tx) {
          if (!tx.metadata) tx.metadata = {};
          if (w.status) tx.metadata.status = w.status;
          if (w.txHash) tx.metadata.txHash = w.txHash;
        }
      }
    } catch {
      // Ignore DB query error
    }

    const result = Array.from(mergedMap.values());
    return result.sort((a, b) => new Date(b.timestamp || 0).getTime() - new Date(a.timestamp || 0).getTime());
  }

  public getUserVirtualAccounts(userId: string): VirtualAccountRecord[] {
    return this.virtualAccounts.get(userId) || [];
  }

  public async addVirtualAccount(userId: string, va: VirtualAccountRecord): Promise<void> {
    const metadataObj = {
      ...(va.metadata || {}),
      ...(va.railLabel ? { railLabel: va.railLabel } : {}),
    };
    const serializedMeta = Object.keys(metadataObj).length > 0 ? JSON.stringify(metadataObj) : null;
    const bicSwift = va.bicSwift || va.bic || null;

    await prisma.virtualAccount.upsert({
      where: {
        provider_accountNumber: {
          provider: va.provider,
          accountNumber: va.accountNumber,
        }
      },
      update: {
        accountName: va.accountName,
        bankName: va.bankName,
        bankCode: va.bankCode,
        currency: va.currency || 'NGN',
        userId,
        routingNumber: va.routingNumber ?? null,
        iban: va.iban ?? null,
        sortCode: va.sortCode ?? null,
        bicSwift,
        bankAddress: va.bankAddress ?? null,
        metadata: serializedMeta,
      },
      create: {
        userId,
        accountNumber: va.accountNumber,
        accountName: va.accountName,
        bankName: va.bankName,
        bankCode: va.bankCode,
        currency: va.currency || 'NGN',
        provider: va.provider,
        routingNumber: va.routingNumber ?? null,
        iban: va.iban ?? null,
        sortCode: va.sortCode ?? null,
        bicSwift,
        bankAddress: va.bankAddress ?? null,
        metadata: serializedMeta,
      }
    });

    const existing = this.virtualAccounts.get(userId) || [];
    const filtered = existing.filter(a => !(a.provider === va.provider && a.accountNumber === va.accountNumber));
    filtered.push({
      ...va,
      ...(bicSwift ? { bicSwift, bic: bicSwift } : {}),
      ...(Object.keys(metadataObj).length > 0 ? { metadata: metadataObj } : {}),
    });
    this.virtualAccounts.set(userId, filtered);
  }

  public async getUserVirtualAccountsAsync(userId: string): Promise<VirtualAccountRecord[]> {
    try {
      const dbAccounts = await prisma.virtualAccount.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' }
      });
      const mapped: VirtualAccountRecord[] = dbAccounts.map(mapDbVirtualAccount);
      this.virtualAccounts.set(userId, mapped);
      return mapped;
    } catch (err: any) {
      console.warn('[LedgerService] VirtualAccount DB query warning:', err?.message || err);
    }

    return this.getUserVirtualAccounts(userId);
  }

  public getUserWallets(userId: string): Array<{ chain: string; address: string; privyWalletId?: string; metadata?: Record<string, any> }> | undefined {
    const user = this.users.get(userId);
    return user?.wallets;
  }

  public setUserWallets(
    userId: string,
    wallets: Array<{ chain: string; address: string; privyWalletId?: string; metadata?: Record<string, any> }>
  ): void {
    const user = this.users.get(userId);
    if (user) {
      user.wallets = wallets;
      this.users.set(userId, user);

      for (const w of wallets) {
        if (!w.address) continue;
        const resolvedPrivyWalletId =
          w.privyWalletId ||
          (typeof w.metadata?.privyWalletId === 'string' ? w.metadata.privyWalletId : undefined);
        void this.syncWalletToDb(userId, {
          chain: w.chain,
          address: w.address,
          tokenAddress: w.metadata?.tokenAddress,
          privyWalletId: resolvedPrivyWalletId,
          metadata: w.metadata
        });
      }
    }
  }

  public saveUserPushToken(userId: string, token: string): void {
    const user = this.users.get(userId);
    if (user) {
      user.expoPushToken = token;
      this.users.set(userId, user);
    }

    prisma.user.update({
      where: { id: userId },
      data: { expoPushToken: token }
    }).catch((err: any) => {
      console.warn(`[LedgerService] Save push token for ${userId} failed:`, err?.message || err);
    });
  }

  public getUserPushToken(userId: string): string | undefined {
    return this.users.get(userId)?.expoPushToken;
  }

  public async getUserPushTokenAsync(userId: string): Promise<string | undefined> {
    const cached = this.users.get(userId)?.expoPushToken;
    if (cached) return cached;

    try {
      const dbUser = await prisma.user.findUnique({
        where: { id: userId },
        select: { expoPushToken: true }
      });
      if (dbUser?.expoPushToken) {
        const user = this.users.get(userId);
        if (user) {
          user.expoPushToken = dbUser.expoPushToken;
          this.users.set(userId, user);
        }
        return dbUser.expoPushToken;
      }
    } catch (err: any) {
      console.warn(`[LedgerService] Push token DB lookup warning for ${userId}:`, err?.message || err);
    }

    return undefined;
  }

  public getAllUsers(): UserRecord[] {
    return Array.from(this.users.values()).filter((u) => u.status !== 'DELETED');
  }

  /**
   * Atomically credits a user's USDC BalanceAccount in Postgres (via creditBalanceAtomicDetailed),
   * writes an idempotent LedgerEntry, adds an in-app notification, and sends an Expo Push notification.
   */
  public async creditUserBalance(
    userId: string,
    amountUSDC: number,
    reference: string,
    metadata?: Record<string, any>
  ): Promise<number> {
    const refId = reference || `dep_${Date.now()}`;
    const { newBalance, alreadyProcessed } = await this.creditBalanceAtomicDetailed({
      userId,
      amountUSDC,
      reference: refId,
      type: 'DEPOSIT_CREDIT',
      metadata,
    });

    if (alreadyProcessed) {
      return newBalance;
    }

    const amountNGN =
      typeof metadata?.amountNGN === 'number' && metadata.amountNGN > 0
        ? metadata.amountNGN
        : undefined;
    const tokenSymbol =
      typeof metadata?.tokenSymbol === 'string' && metadata.tokenSymbol
        ? metadata.tokenSymbol
        : 'USDC';

    this.recordTransaction({
      fromUserId: amountNGN ? 'FIAT_DEPOSIT' : 'CHAIN_DEPOSIT',
      toUserId: userId,
      amount: amountUSDC,
      currency: tokenSymbol,
      reference: refId,
      timestamp: new Date().toISOString(),
      metadata: {
        type: 'DEPOSIT',
        ...metadata
      }
    });

    const notificationBody = amountNGN
      ? `You received ₦${Math.round(amountNGN).toLocaleString('en-NG')} (${amountUSDC.toFixed(2)} USDC) via bank transfer into your Kudi wallet.`
      : `You received ${amountUSDC.toFixed(2)} ${tokenSymbol} into your Kudi wallet balance.`;

    this.addNotification(
      userId,
      'Deposit Received',
      notificationBody,
      'PAYMENT_RECEIVED',
      { amountUSDC, amountNGN, tokenSymbol, reference: refId, ...metadata }
    );

    void this.getUserPushTokenAsync(userId)
      .then((pushToken) => {
        if (!pushToken) return;
        return sendPushNotification(pushToken, 'DEPOSIT_RECEIVED', {
          amountUSDC,
          amountNGN,
          tokenSymbol,
          chain: metadata?.chain,
          provider: metadata?.provider,
          reference: refId,
          newBalance
        });
      })
      .catch((err: any) => {
        console.warn(`[LedgerService] Deposit push notification warning for ${userId}:`, err?.message || err);
      });

    return newBalance;
  }

  public async getUserNotifications(userId: string): Promise<NotificationRecord[]> {
    try {
      const rows = await prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 100
      });
      const records: NotificationRecord[] = rows.map(n => ({
        id: n.id,
        userId: n.userId,
        title: n.title,
        body: n.body,
        type: n.type,
        read: n.read,
        createdAt: n.createdAt.toISOString(),
        data: parseJsonSafe(n.data) || undefined
      }));
      this.notifications.set(userId, records);
      return records;
    } catch (err: any) {
      console.warn('[LedgerService] DB getUserNotifications fallback warning:', err?.message);
      const list = this.notifications.get(userId) || [];
      return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
  }

  public addNotification(
    userId: string,
    title: string,
    body: string,
    type: string = 'SYSTEM',
    data?: Record<string, any>
  ): NotificationRecord {
    const list = this.notifications.get(userId) || [];
    const item: NotificationRecord = {
      id: `noti_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      userId,
      title,
      body,
      type,
      read: false,
      createdAt: new Date().toISOString(),
      data
    };
    list.unshift(item);
    this.notifications.set(userId, list);

    prisma.notification.create({
      data: {
        id: item.id,
        userId,
        title,
        body,
        type,
        read: false,
        data: data ? JSON.stringify(data) : null
      }
    }).catch(err => console.warn('[LedgerService] DB notification creation warning:', err?.message));

    return item;
  }

  public async markNotificationRead(userId: string, notificationId: string): Promise<boolean> {
    const list = this.notifications.get(userId) || [];
    const target = list.find(n => n.id === notificationId);
    if (target) target.read = true;
    try {
      const res = await prisma.notification.updateMany({
        where: { id: notificationId, userId },
        data: { read: true }
      });
      return res.count > 0 || !!target;
    } catch (err: any) {
      console.warn('[LedgerService] DB notification update warning:', err?.message);
      return !!target;
    }
  }

  public async markAllNotificationsRead(userId: string): Promise<number> {
    const list = this.notifications.get(userId) || [];
    let count = 0;
    list.forEach(n => {
      if (!n.read) {
        n.read = true;
        count++;
      }
    });
    try {
      const res = await prisma.notification.updateMany({
        where: { userId, read: false },
        data: { read: true }
      });
      return Math.max(count, res.count);
    } catch (err: any) {
      console.warn('[LedgerService] DB markAllNotificationsRead warning:', err?.message);
      return count;
    }
  }

  public isSignatureProcessed(signature: string): boolean {
    return this.processedSignatures.has(signature);
  }

  public markSignatureProcessed(signature: string): void {
    this.processedSignatures.add(signature);

    prisma.processedSignature.upsert({
      where: { signature },
      update: {},
      create: { signature }
    }).catch(err => console.warn('[LedgerService] DB processed signature record warning:', err?.message));
  }

  /**
   * Atomically debits the user's USDC BalanceAccount AND inserts the PENDING Withdrawal
   * row in ONE single Postgres transaction. A failed debit or daily-limit check can NEVER
   * leave an orphaned PENDING withdrawal row for the worker to broadcast.
   */
  public async createWithdrawal(params: {
    reference: string;
    userId: string;
    amountUSDC: number;
    feeUSDC?: number;
    toAddress: string;
    chain: string;
    dailyLimit?: { amountNGN: number; limitNGN: number; sourceType?: string; metadata?: Record<string, any> };
  }): Promise<CryptoWithdrawal> {
    const now = new Date();
    const nowIso = now.toISOString();
    const feeUSDC = Number.isFinite(params.feeUSDC) ? Number(params.feeUSDC) : 0.01;
    const totalDebitUSDC = roundAssetAmount(params.amountUSDC + feeUSDC, 'USDC');
    if (!Number.isFinite(totalDebitUSDC) || totalDebitUSDC <= 0) {
      throw new Error('Withdrawal amount must be positive');
    }

    const withdrawal: CryptoWithdrawal = {
      id: `wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      reference: params.reference,
      userId: params.userId,
      amountUSDC: params.amountUSDC,
      toAddress: params.toAddress,
      chain: params.chain as CryptoWithdrawal['chain'],
      feeUSDC,
      status: WithdrawalStatus.PENDING,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    const newBalance = await prisma.$transaction(async (tx) => {
      const latestRows: any[] = await tx.$queryRaw`
        SELECT "resultingBalanceUSDC"
        FROM "LedgerEntry"
        WHERE "userId" = ${params.userId}
          AND type = ANY(${USDC_LEDGER_TYPES})
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
      const initialBalance = latestRows.length ? Number(latestRows[0].resultingBalanceUSDC) : (this.ledger.get(params.userId) || 0);

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${params.userId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const rows: any[] = await tx.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${params.userId} AND asset = 'USDC'
        FOR UPDATE
      `;
      const current = rows.length ? Number(rows[0].availableUSDC) : 0;
      if (current + 1e-9 < totalDebitUSDC) {
        throw new Error(`INSUFFICIENT_BALANCE:${current}`);
      }

      if (params.dailyLimit) {
        const amountNGN = Math.max(0, Math.floor(params.dailyLimit.amountNGN));
        const limitNGN = Math.max(0, Math.floor(params.dailyLimit.limitNGN));
        await tx.$executeRaw`
          INSERT INTO "SpendLimitWindow" (id, "userId", "spentDate", "createdAt", "updatedAt")
          VALUES (gen_random_uuid(), ${params.userId}, date_trunc('day', NOW()), NOW(), NOW())
          ON CONFLICT ("userId", "spentDate") DO UPDATE SET "updatedAt" = "SpendLimitWindow"."updatedAt"
        `;
        await tx.$queryRaw`
          SELECT id
          FROM "SpendLimitWindow"
          WHERE "userId" = ${params.userId}
            AND "spentDate" = date_trunc('day', NOW())
          FOR UPDATE
        `;
        const spentRows: any[] = await tx.$queryRaw`
          SELECT COALESCE(SUM("amountNGN"), 0) AS "spentTodayNGN"
          FROM "SpendLimitEntry"
          WHERE "userId" = ${params.userId}
            AND "spentDate" = date_trunc('day', NOW())
            AND status = 'APPLIED'
        `;
        const spentTodayNGN = spentRows.length ? Math.floor(Number(spentRows[0].spentTodayNGN || 0)) : 0;
        if (limitNGN <= 0 || spentTodayNGN + amountNGN > limitNGN) {
          throw new Error(`DAILY_LIMIT_EXCEEDED:${spentTodayNGN}:${limitNGN}:${amountNGN}`);
        }
      }

      const next = Math.max(0, roundAssetAmount(current - totalDebitUSDC, 'USDC'));

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${next}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${params.userId} AND asset = 'USDC'
      `;

      const ledgerMeta = {
        ...withdrawal,
        asset: 'USDC',
        type: 'CRYPTO_SEND_DEBIT',
        title: `Send to ${params.chain.toUpperCase()}`,
        subtitle: `${params.toAddress.slice(0, 6)}...${params.toAddress.slice(-4)}`,
        amountNGN: params.dailyLimit?.amountNGN,
        feeUSDC,
        totalDebitUSDC,
      };

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${params.userId},
          'CRYPTO_SEND_DEBIT',
          ${totalDebitUSDC},
          ${next},
          ${params.reference},
          ${JSON.stringify(ledgerMeta)},
          NOW()
        )
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      if (params.dailyLimit) {
        await tx.$executeRaw`
          INSERT INTO "SpendLimitEntry" (
            id, "userId", reference, "sourceType", "amountUSDC", "amountNGN", "limitNGN", "spentDate", status, metadata, "createdAt", "updatedAt"
          ) VALUES (
            gen_random_uuid(),
            ${params.userId},
            ${params.reference},
            ${params.dailyLimit.sourceType || 'CRYPTO_SEND_DEBIT'},
            ${totalDebitUSDC},
            ${Math.max(0, Math.floor(params.dailyLimit.amountNGN))},
            ${Math.max(0, Math.floor(params.dailyLimit.limitNGN))},
            date_trunc('day', NOW()),
            'APPLIED',
            ${JSON.stringify(params.dailyLimit.metadata || ledgerMeta)},
            NOW(),
            NOW()
          )
          ON CONFLICT (reference) DO NOTHING
        `;
      }

      await tx.$executeRaw`
        INSERT INTO "Withdrawal" (id, reference, "userId", "amountUSDC", "feeUSDC", "toAddress", chain, status, "txHash", "blockNumber", "failureReason", "createdAt", "updatedAt")
        VALUES (
          ${withdrawal.id},
          ${withdrawal.reference},
          ${withdrawal.userId},
          ${withdrawal.amountUSDC},
          ${feeUSDC},
          ${withdrawal.toAddress},
          ${withdrawal.chain},
          ${WithdrawalStatus.PENDING},
          NULL,
          NULL,
          NULL,
          ${now},
          ${now}
        )
      `;

      return next;
    });

    // Update in-memory caches ONLY after atomic commit succeeds
    this.ledger.set(params.userId, newBalance);
    this.withdrawals.set(params.reference, withdrawal);
    this.recordTransaction({
      fromUserId: params.userId,
      toUserId: `onchain_${params.chain}_${params.toAddress.slice(0, 8)}`,
      amount: params.amountUSDC.toFixed(2),
      currency: params.chain === 'monad' ? 'AUSD' : 'USDC',
      reference: params.reference,
      timestamp: nowIso,
      metadata: {
        title: `Send to ${params.chain.toUpperCase()}`,
        subtitle: `${params.toAddress.slice(0, 6)}...${params.toAddress.slice(-4)}`,
        type: 'SPEND_ONCHAIN',
        chain: params.chain,
        status: WithdrawalStatus.PENDING
      }
    });

    return withdrawal;
  }

  public updateWithdrawal(
    reference: string,
    update: Partial<Pick<CryptoWithdrawal, 'status' | 'txHash' | 'blockNumber' | 'failureReason'>>
  ): CryptoWithdrawal | undefined {
    const withdrawal = this.withdrawals.get(reference);
    if (!withdrawal) return undefined;

    Object.assign(withdrawal, { ...update, updatedAt: new Date().toISOString() });
    this.withdrawals.set(reference, withdrawal);

    const tx = this.transactions.get(reference);
    if (tx && tx.metadata) {
      tx.metadata.status = update.status;
      if (update.txHash) tx.metadata.txHash = update.txHash;
    }

    void this.persistWithdrawal(withdrawal);
    return withdrawal;
  }

  public getWithdrawal(reference: string): CryptoWithdrawal | undefined {
    return this.withdrawals.get(reference);
  }

  public async getWithdrawalAsync(reference: string): Promise<CryptoWithdrawal | undefined> {
    try {
      const rows: any[] = await prisma.$queryRaw`
        SELECT id, reference, "userId", "amountUSDC", "feeUSDC", "toAddress", chain, status, "txHash", "blockNumber", "failureReason", "createdAt", "updatedAt"
        FROM "Withdrawal"
        WHERE reference = ${reference} OR "txHash" = ${reference}
        LIMIT 1
      `;
      if (rows.length > 0) {
        const withdrawal = this.rowToWithdrawal(rows[0]);
        this.withdrawals.set(reference, withdrawal);
        return withdrawal;
      }
    } catch (err: any) {
      console.warn('[LedgerService] DB withdrawal lookup warning:', err?.message || err);
    }
    return this.withdrawals.get(reference);
  }

  public async rollbackWithdrawal(reference: string, userId: string, amountUSDC: number): Promise<void> {
    const updated = this.updateWithdrawal(reference, {
      status: WithdrawalStatus.FAILED,
      failureReason: 'Balance restored after broadcast failure'
    });
    if (updated) {
      await this.persistWithdrawal(updated);
    } else {
      await prisma.$executeRaw`
        UPDATE "Withdrawal"
        SET status = 'FAILED', "failureReason" = 'Balance restored after broadcast failure', "updatedAt" = NOW()
        WHERE reference = ${reference}
      `.catch(() => {});
    }

    await this.releaseSpendLimitEntry(reference, 'BROADCAST_FAILURE');

    await this.creditBalanceAtomic({
      userId,
      amountUSDC,
      reference: `rev_${reference}`,
      type: 'CRYPTO_SEND_REVERSAL',
      metadata: {
        reference,
        reason: 'BROADCAST_FAILURE',
        type: 'CRYPTO_SEND_REVERSAL',
        title: 'Crypto Send Reversal',
        subtitle: 'Restored to Balance'
      }
    });

    this.addNotification(
      userId,
      'Crypto Send Failed',
      `Your send of ${amountUSDC.toFixed(2)} USDC failed. Your balance has been restored.`,
      'PAYMENT_FAILED',
      { reference, amountUSDC }
    );

    console.log(`[LedgerService] Rolled back ${amountUSDC} USDC for withdrawal ${reference} — balance restored for ${userId}`);
  }
}
