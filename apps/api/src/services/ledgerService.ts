import { KYCStatus, KYCTier, CryptoWithdrawal, WithdrawalStatus, MultiCurrencyBalances, WalletAssetCode } from '@kudi/types';
import { prisma } from '@kudi/database';
import { hashPin } from '../utils/hash';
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

/**
 * LedgerService — Production Ready Ledger Engine
 *
 * 100% Prisma PostgreSQL (Neon DB) Native.
 * No JSON files, no disk fallback storage.
 */
export class LedgerService {
  /**
   * Raw SQL ledger entry insert — bypasses Prisma's enum type check on the `type` column.
   * The Neon DB `type` column may still be a PostgreSQL enum; casting to the live enum keeps writes compatible until bootstrap normalizes it to text.
   */
  private async createLedgerEntry(params: {
    userId: string;
    type: string;
    amountUSDC: number;
    resultingBalanceUSDC: number;
    referenceId: string;
    metadata?: string | null;
  }): Promise<void> {
    const { userId, type, amountUSDC, resultingBalanceUSDC, referenceId, metadata } = params;
    try {
      await prisma.$executeRaw`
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
      `;
    } catch {
      try {
        await prisma.ledgerEntry.create({
          data: {
            userId,
            type,
            amountUSDC,
            resultingBalanceUSDC,
            referenceId,
            metadata: metadata ?? null
          }
        });
      } catch (err: any) {
        if (err?.code === 'P2002') {
          console.warn(`[LedgerService] Duplicate ledger entry skipped: ${type}:${referenceId}`);
          return;
        }
        console.error('[LedgerService] Critical: DB ledger entry creation error:', err?.message || err);
      }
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

  /**
   * Syncs state directly from Neon PostgreSQL Database on startup.
   */
  public async syncFromDatabase(): Promise<void> {
    try {
      const dbUsers = await prisma.user.findMany({
        include: { wallets: true, virtualAccounts: true }
      });

      for (const u of dbUsers) {
        const userRec: UserRecord = {
          id: u.id,
          privyUserId: u.privyUserId || undefined,
          phoneNumber: u.phoneNumber || undefined,
          email: u.email || undefined,
          fullName: u.fullName || undefined,
          username: u.username || undefined,
          avatarUrl: u.avatarUrl || undefined,
          role: u.role || 'USER',
          passwordHash: u.passwordHash || undefined,
          status: u.status || 'ACTIVE',
          pinHash: u.pinHash || undefined,
          expoPushToken: u.expoPushToken || undefined,
          kycStatus: u.kycStatus as KYCStatus,
          kycTier: u.kycTier as KYCTier,
          wallets: u.wallets.map(w => ({
            chain: w.chain,
            address: w.address,
            metadata: {
              // Restore Privy wallet ID so sweep worker can sign from this wallet after restart
              ...(w.privyWalletId ? { privyWalletId: w.privyWalletId } : {}),
              // Restore any extra metadata (mock flag, etc.)
              ...(w.metadata ? (() => { try { return JSON.parse(w.metadata!); } catch { return {}; } })() : {})
            }
          }))
        };
        this.users.set(u.id, userRec);

        // Map virtual accounts
        if (u.virtualAccounts && u.virtualAccounts.length > 0) {
          this.virtualAccounts.set(
            u.id,
            u.virtualAccounts.map(va => ({
              accountNumber: va.accountNumber,
              accountName: va.accountName,
              bankName: va.bankName,
              bankCode: va.bankCode,
              currency: va.currency,
              provider: va.provider
            }))
          );
        }

        // Fetch latest balance from ledger entries in DB
        try {
          const entries = await prisma.ledgerEntry.findMany({
            where: { userId: u.id },
            orderBy: { createdAt: 'desc' },
            take: 1
          });
          if (entries.length > 0) {
            this.ledger.set(u.id, Number(entries[0].resultingBalanceUSDC));
          }
        } catch {
          try {
            const rawEntries: any[] = await prisma.$queryRaw`
              SELECT "resultingBalanceUSDC" FROM "LedgerEntry"
              WHERE "userId" = ${u.id}
              ORDER BY "createdAt" DESC
              LIMIT 1
            `;
            if (rawEntries.length > 0) {
              this.ledger.set(u.id, Number(rawEntries[0].resultingBalanceUSDC));
            }
          } catch {
            // Ignore if raw query fails
          }
        }
      }

      // Fetch processed signatures
      const sigs = await prisma.processedSignature.findMany();
      sigs.forEach(s => this.processedSignatures.add(s.signature));

      // Fetch notifications
      const notifs = await prisma.notification.findMany({
        orderBy: { createdAt: 'desc' }
      });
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
          data: n.data ? JSON.parse(n.data) : undefined
        });
        this.notifications.set(n.userId, list);
      }

      console.log(`[LedgerService] 🐘 Successfully synced ${dbUsers.length} user(s) & ${sigs.length} signature(s) from Neon DB.`);
    } catch (err: any) {
      console.warn('[LedgerService] Warning syncing from Neon DB:', err?.message || err);
    }
  }

  /**
   * Upsert User record in Neon DB.
   */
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
          kycMethod: user.kycMethod || undefined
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
          kycMethod: user.kycMethod || undefined
        }
      });
      console.log(`[LedgerService] 🐘 User ${user.id} saved directly to Neon DB.`);
      return true;
    } catch (err: any) {
      console.warn(`[LedgerService] ⚠️ Sync user ${user.id} to Neon DB error:`, err?.message);
      if (throwOnError) throw err;
      return false;
    }
  }

  /**
   * Upsert Wallet record in Neon DB.
   */
  public async syncWalletToDb(userId: string, wallet: { chain: string; address: string; tokenAddress?: string; privyWalletId?: string; metadata?: Record<string, any> }): Promise<void> {
    if (!wallet.address) return;
    try {
      const user = this.users.get(userId);
      if (user) {
        await this.syncUserToDb(user);
      }

      const rawPrivyWalletId = (wallet as any).privyWalletId || (typeof wallet.metadata?.privyWalletId === 'string' ? wallet.metadata.privyWalletId : null);
      const privyWalletId = rawPrivyWalletId;
      const custodyType = privyWalletId ? 'SERVER_CUSTODY' : 'SERVER_CUSTODY';
      const metadata = wallet.metadata ? JSON.stringify(wallet.metadata) : null;

      await prisma.$executeRaw`
        INSERT INTO "Wallet" (id, "userId", chain, address, "tokenAddress", "privyWalletId", "custodyType", metadata, "createdAt")
        VALUES (gen_random_uuid(), ${userId}, ${wallet.chain}, ${wallet.address}, ${wallet.tokenAddress || null}, ${privyWalletId}, ${custodyType}, ${metadata}, NOW())
        ON CONFLICT (address) DO UPDATE SET
          "userId" = EXCLUDED."userId",
          chain = EXCLUDED.chain,
          "tokenAddress" = EXCLUDED."tokenAddress",
          "privyWalletId" = COALESCE(EXCLUDED."privyWalletId", "Wallet"."privyWalletId"),
          "custodyType" = EXCLUDED."custodyType",
          metadata = COALESCE(EXCLUDED.metadata, "Wallet".metadata)
      `;
      console.log(`[LedgerService] 🐘 Wallet ${wallet.chain}:${wallet.address.slice(0, 10)}... saved directly to Neon DB for ${userId}.`);
    } catch (err: any) {
      console.warn(`[LedgerService] ⚠️ Sync wallet ${wallet.address} to Neon DB error:`, err?.message);
    }
  }

  public registerUser(userId: string, phoneNumber?: string, email?: string, privyUserId?: string): UserRecord {
    const cleanEmail = email?.trim().toLowerCase();
    const cleanPhone = phoneNumber?.trim();
    const cleanPrivy = privyUserId?.trim();

    // Check if user already exists (by ID first, then by identifier)
    // Never overwrite existing status, role, email, or phoneNumber.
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

  /**
   * Async variant of findUserByPrivyOrEmail with a DB fallback.
   *
   * Root cause of the duplicate-account bug:
   *   syncFromDatabase() is async — if a login request arrives before it finishes
   *   (e.g. server just restarted), the in-memory map is empty → user not found
   *   → new usr_${Date.now()} created → duplicate account with new wallets.
   *
   * This method solves it by querying the DB directly when the in-memory map misses.
   * It also re-hydrates the in-memory cache so subsequent calls are fast.
   */
  public async findOrFetchUserByIdentifier(
    privyUserId?: string,
    email?: string,
    phoneNumber?: string
  ): Promise<UserRecord | undefined> {
    // Fast path: check in-memory cache first
    const inMemory = this.findUserByPrivyOrEmail(privyUserId, email, phoneNumber);
    if (inMemory) return inMemory;

    // DB fallback — handles race condition where syncFromDatabase hasn't completed yet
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
        where: { OR: orFilters },
        include: { wallets: true, virtualAccounts: true }
      });

      if (!dbUser) return undefined;

      console.log(`[LedgerService] 🔁 DB fallback hit for ${cleanEmail || cleanPrivy || cleanPhone} — re-hydrating in-memory cache.`);

      // Hydrate in-memory cache from DB record so subsequent requests are fast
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
        wallets: (dbUser.wallets || []).map((w: any) => ({
          chain: w.chain,
          address: w.address,
          metadata: {
            ...(w.privyWalletId ? { privyWalletId: w.privyWalletId } : {}),
            ...(w.metadata ? (() => { try { return JSON.parse(w.metadata); } catch { return {}; } })() : {})
          }
        }))
      };

      this.users.set(dbUser.id, userRec);

      // Also restore virtual accounts
      if (dbUser.virtualAccounts && dbUser.virtualAccounts.length > 0) {
        this.virtualAccounts.set(
          dbUser.id,
          dbUser.virtualAccounts.map((va: any) => ({
            accountNumber: va.accountNumber,
            accountName: va.accountName,
            bankName: va.bankName,
            bankCode: va.bankCode,
            currency: va.currency,
            provider: va.provider
          }))
        );
      }

      // Restore balance from DB
      try {
        const rawEntries: any[] = await prisma.$queryRaw`
          SELECT "resultingBalanceUSDC" FROM "LedgerEntry"
          WHERE "userId" = ${dbUser.id}
          ORDER BY "createdAt" DESC
          LIMIT 1
        `;
        if (rawEntries.length > 0) {
          this.ledger.set(dbUser.id, Number(rawEntries[0].resultingBalanceUSDC));
        }
      } catch {
        // Non-fatal: balance will be 0 until syncFromDatabase completes
      }

      return userRec;
    } catch (err: any) {
      console.warn('[LedgerService] DB fallback lookup error:', err?.message || err);
      return undefined;
    }
  }

  public updateUserKYC(userId: string, status: KYCStatus, tier: KYCTier, kycMethod?: string): void {
    const user = this.users.get(userId) || { id: userId, kycStatus: status, kycTier: tier, kycMethod };
    user.kycStatus = status;
    user.kycTier = tier;
    if (kycMethod) user.kycMethod = kycMethod;
    this.users.set(userId, user);
    void this.syncUserToDb(user);
  }

  public setUserPin(userId: string, pin: string): void {
    const user = this.users.get(userId) || { id: userId, kycStatus: KYCStatus.NOT_STARTED, kycTier: KYCTier.UNVERIFIED };
    user.pinHash = hashPin(pin);
    this.users.set(userId, user);
    void this.syncUserToDb(user);
  }

  public updateUserProfile(userId: string, data: { fullName?: string; firstName?: string; lastName?: string; username?: string; dob?: string; avatarUrl?: string; profileCompleted?: boolean }): UserRecord {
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

  public async deleteUser(userId: string): Promise<boolean> {
    // 1. Purge from in-memory users map
    this.users.delete(userId);

    // 2. Cascade delete all child database records in an atomic Prisma transaction
    try {
      await prisma.$transaction([
        prisma.balanceAccount.deleteMany({ where: { userId } }),
        prisma.ledgerEntry.deleteMany({ where: { userId } }),
        prisma.wallet.deleteMany({ where: { userId } }),
        prisma.deposit.deleteMany({ where: { userId } }),
        prisma.withdrawal.deleteMany({ where: { userId } }),
        prisma.spendTransaction.deleteMany({ where: { userId } }),
        prisma.notification.deleteMany({ where: { userId } }),
        prisma.virtualAccount.deleteMany({ where: { userId } }),
        prisma.spendLimitEntry.deleteMany({ where: { userId } }),
        prisma.spendLimitWindow.deleteMany({ where: { userId } }),
        prisma.transfer.deleteMany({ where: { userId } }),
        prisma.transferMetadata.deleteMany({ where: { userId } }),
        prisma.referral.deleteMany({ where: { OR: [{ referrerId: userId }, { inviteeId: userId }] } }),
        prisma.referralCode.deleteMany({ where: { userId } }),
        prisma.user.delete({ where: { id: userId } })
      ]);
      console.log(`[LedgerService] 🗑️ User ${userId} and all related records completely purged.`);
      return true;
    } catch (err: any) {
      console.error(`[LedgerService] Transaction delete failed for ${userId}, trying fallback:`, err?.message || err);
      try {
        await prisma.$executeRaw`DELETE FROM "BalanceAccount" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "LedgerEntry" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "Wallet" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "Deposit" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "Withdrawal" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "SpendTransaction" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "Notification" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "VirtualAccount" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "SpendLimitEntry" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "SpendLimitWindow" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "Transfer" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "TransferMetadata" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "Referral" WHERE "referrerId" = ${userId} OR "inviteeId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "ReferralCode" WHERE "userId" = ${userId}`;
        await prisma.$executeRaw`DELETE FROM "User" WHERE id = ${userId}`;
        console.log(`[LedgerService] 🗑️ User ${userId} completely purged via raw SQL.`);
        return true;
      } catch (rawErr: any) {
        console.error(`[LedgerService] Raw SQL delete failed for ${userId}:`, rawErr?.message || rawErr);
        throw rawErr;
      }
    }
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

  public async debitAssetAsync(
    userId: string,
    asset: WalletAssetCode,
    amount: number,
    referenceId: string,
    metadata?: Record<string, unknown>
  ): Promise<{ success: boolean; newBalance: number; error?: string }> {
    const cleanAmount = Math.round(amount * 100) / 100;
    if (!(cleanAmount > 0)) return { success: false, newBalance: 0, error: 'Amount must be greater than zero' };

    return prisma.$transaction(async (tx) => {
      const existing = await tx.balanceAccount.findUnique({
        where: { userId_asset: { userId, asset } },
      });
      const current = Number(existing?.availableUSDC ?? 0);
      if (current + 1e-9 < cleanAmount) {
        return { success: false, newBalance: current, error: `Insufficient ${asset} balance` };
      }
      const next = Math.max(0, Math.round((current - cleanAmount) * 100) / 100);
      await tx.balanceAccount.upsert({
        where: { userId_asset: { userId, asset } },
        update: { availableUSDC: next, version: { increment: 1 } },
        create: { userId, asset, availableUSDC: next, reservedUSDC: 0 },
      });
      if (asset === 'USDC') this.ledger.set(userId, next);
      await this.createLedgerEntry({
        userId,
        type: `${asset}_DEBIT`,
        amountUSDC: -cleanAmount,
        resultingBalanceUSDC: next,
        referenceId,
        metadata: JSON.stringify({ asset, ...(metadata || {}) }),
      });
      return { success: true, newBalance: next };
    });
  }

  public async creditAssetAsync(
    userId: string,
    asset: WalletAssetCode,
    amount: number,
    referenceId: string,
    metadata?: Record<string, unknown>
  ): Promise<number> {
    const cleanAmount = Math.round(amount * 100) / 100;
    if (!(cleanAmount > 0)) return this.getAssetBalanceAsync(userId, asset);

    return prisma.$transaction(async (tx) => {
      const existing = await tx.balanceAccount.findUnique({
        where: { userId_asset: { userId, asset } },
      });
      const current = Number(existing?.availableUSDC ?? 0);
      const next = Math.round((current + cleanAmount) * 100) / 100;
      await tx.balanceAccount.upsert({
        where: { userId_asset: { userId, asset } },
        update: { availableUSDC: next, version: { increment: 1 } },
        create: { userId, asset, availableUSDC: next, reservedUSDC: 0 },
      });
      if (asset === 'USDC') this.ledger.set(userId, next);
      await this.createLedgerEntry({
        userId,
        type: `${asset}_CREDIT`,
        amountUSDC: cleanAmount,
        resultingBalanceUSDC: next,
        referenceId,
        metadata: JSON.stringify({ asset, ...(metadata || {}) }),
      });
      return next;
    });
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
    const cleanFrom = Math.round(params.fromAmount * 100) / 100;
    const cleanTo = Math.round(params.toAmount * 100) / 100;
    if (!(cleanFrom > 0) || !(cleanTo > 0)) {
      return { success: false, error: 'Conversion amount must be greater than zero' };
    }
    if (fromAsset === toAsset) {
      return { success: false, error: 'Source and destination currencies must differ' };
    }

    const result = await prisma.$transaction(async (tx) => {
      const src = await tx.balanceAccount.findUnique({
        where: { userId_asset: { userId, asset: fromAsset } },
      });
      const srcBal = Number(src?.availableUSDC ?? 0);
      if (srcBal + 1e-9 < cleanFrom) {
        return { ok: false as const, error: `Insufficient ${fromAsset} balance` };
      }

      const nextSrc = Math.max(0, Math.round((srcBal - cleanFrom) * 100) / 100);
      await tx.balanceAccount.upsert({
        where: { userId_asset: { userId, asset: fromAsset } },
        update: { availableUSDC: nextSrc, version: { increment: 1 } },
        create: { userId, asset: fromAsset, availableUSDC: nextSrc, reservedUSDC: 0 },
      });

      const dst = await tx.balanceAccount.findUnique({
        where: { userId_asset: { userId, asset: toAsset } },
      });
      const dstBal = Number(dst?.availableUSDC ?? 0);
      const nextDst = Math.round((dstBal + cleanTo) * 100) / 100;
      await tx.balanceAccount.upsert({
        where: { userId_asset: { userId, asset: toAsset } },
        update: { availableUSDC: nextDst, version: { increment: 1 } },
        create: { userId, asset: toAsset, availableUSDC: nextDst, reservedUSDC: 0 },
      });

      if (fromAsset === 'USDC') this.ledger.set(userId, nextSrc);
      if (toAsset === 'USDC') this.ledger.set(userId, nextDst);

      return { ok: true as const, nextSrc, nextDst };
    });

    if (!result.ok) {
      return { success: false, error: result.error };
    }

    await this.createLedgerEntry({
      userId,
      type: 'FX_CONVERT',
      amountUSDC: fromAsset === 'USDC' ? -cleanFrom : toAsset === 'USDC' ? cleanTo : 0,
      resultingBalanceUSDC: await this.getBalanceAsync(userId),
      referenceId: reference,
      metadata: JSON.stringify({ fromAsset, toAsset, fromAmount: cleanFrom, toAmount: cleanTo, rate }),
    });

    const balances = await this.getMultiCurrencyBalancesAsync(userId);
    return { success: true, balances };
  }

  public setBalance(userId: string, newBalance: number): void {
    this.ledger.set(userId, newBalance);
    void this.ensureBalanceAccount(userId, newBalance).catch((err) =>
      console.warn('[LedgerService] BalanceAccount sync warning:', err?.message || err)
    );
  }

  private async latestLedgerBalance(userId: string): Promise<number> {
    const rows: any[] = await prisma.$queryRaw`
      SELECT "resultingBalanceUSDC"
      FROM "LedgerEntry"
      WHERE "userId" = ${userId}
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

    const initialBalance = seedBalance ?? await this.latestLedgerBalance(userId);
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
    const { userId, amountUSDC, reference, type, metadata, dailyLimit } = params;
    if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) {
      throw new Error('Debit amount must be positive');
    }

    const newBalance = await prisma.$transaction(async (tx) => {
      const latestRows: any[] = await tx.$queryRaw`
        SELECT "resultingBalanceUSDC"
        FROM "LedgerEntry"
        WHERE "userId" = ${userId}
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
      if (current < amountUSDC) {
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

      const next = current - amountUSDC;

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${next}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = 'USDC'
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (gen_random_uuid(), ${userId}, ${type}, ${amountUSDC}, ${next}, ${reference}, ${metadata ? JSON.stringify(metadata) : null}, NOW())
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

  public async creditBalanceAtomic(params: {
    userId: string;
    amountUSDC: number;
    reference: string;
    type: string;
    metadata?: Record<string, any>;
  }): Promise<number> {
    const { userId, amountUSDC, reference, type, metadata } = params;
    if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) {
      throw new Error('Credit amount must be positive');
    }

    const newBalance = await prisma.$transaction(async (tx) => {
      // 1. Idempotency check: if this (type, referenceId) was already processed, return current balance
      const existingEntry: any[] = await tx.$queryRaw`
        SELECT id FROM "LedgerEntry"
        WHERE type = ${type} AND "referenceId" = ${reference}
        LIMIT 1
      `;

      const rows: any[] = await tx.$queryRaw`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${userId} AND asset = 'USDC'
        FOR UPDATE
      `;

      const latestRows: any[] = await tx.$queryRaw`
        SELECT "resultingBalanceUSDC"
        FROM "LedgerEntry"
        WHERE "userId" = ${userId}
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
      const initialBalance = latestRows.length ? Number(latestRows[0].resultingBalanceUSDC) : (this.ledger.get(userId) || 0);
      const current = rows.length ? Number(rows[0].availableUSDC) : initialBalance;

      if (existingEntry.length > 0) {
        console.log(`[LedgerService] Credit ${type}:${reference} already processed — skipping duplicate credit.`);
        return current;
      }

      // 2. Reversal safety check: if this is a reversal, ensure a matching SPEND_DEBIT exists
      if (type === 'SPEND_REVERSAL' || reference.startsWith('rev_')) {
        const originalRef = reference.replace(/^rev_/, '');
        const matchingDebit: any[] = await tx.$queryRaw`
          SELECT id FROM "LedgerEntry"
          WHERE type = 'SPEND_DEBIT' AND "referenceId" = ${originalRef}
          LIMIT 1
        `;
        if (matchingDebit.length === 0) {
          console.warn(`[LedgerService] ⚠️ Refusing reversal credit for ${reference}: original SPEND_DEBIT (${originalRef}) was never recorded.`);
          return current;
        }
      }

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${userId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const next = current + amountUSDC;

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${next}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${userId} AND asset = 'USDC'
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (gen_random_uuid(), ${userId}, ${type}, ${amountUSDC}, ${next}, ${reference}, ${metadata ? JSON.stringify(metadata) : null}, NOW())
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      return next;
    });

    this.ledger.set(userId, newBalance);
    return newBalance;
  }

  public recordSpend(reference: string, record: any): void {
    this.spends.set(reference, record);

    prisma.spendTransaction.upsert({
      where: { reference },
      update: {
        status: record.status || 'PENDING',
        payoutProvider: record.payoutProvider || undefined,
        providerReference: record.providerReference || undefined
      },
      create: {
        userId: record.userId,
        reference,
        amountUSDC: Number(record.amountUSDC) || 0,
        exchangeRateNGN: Number(record.exchangeRateNGN) || 1585.50,
        amountNGN: Number(record.amountNGN) || 0,
        feeNGN: Number(record.feeNGN) || 0,
        recipientBankCode: record.recipientBankCode || '000',
        recipientAccountNumber: record.recipientAccountNumber || '0000000000',
        recipientAccountName: record.recipientAccountName || 'Unknown',
        payoutProvider: record.payoutProvider || 'UNKNOWN',
        providerReference: record.providerReference || null,
        status: record.status || 'PENDING'
      }
    }).catch(err => console.warn('[LedgerService] DB spend transaction record warning:', err?.message));

    // Record LedgerEntry debit directly in Neon DB (raw SQL to bypass enum type mismatch)
    const currentBal = this.getBalance(record.userId);
    void this.createLedgerEntry({
      userId: record.userId,
      type: 'SPEND_DEBIT',
      amountUSDC: Number(record.amountUSDC) || 0,
      resultingBalanceUSDC: currentBal,
      referenceId: reference,
      metadata: JSON.stringify({
        title: 'Bank Payout',
        subtitle: `${record.recipientAccountName || 'Bank Transfer'} (${record.recipientAccountNumber || ''})`,
        amountNGN: record.amountNGN,
        exchangeRateNGN: record.exchangeRateNGN,
        recipientBankCode: record.recipientBankCode
      })
    });
  }

  public getSpend(reference: string): any {
    return this.spends.get(reference);
  }

  public async reverseSpendTransaction(
    reference: string,
    reason: string = 'PAYOUT_FAILED'
  ): Promise<{ reversed: boolean; message: string }> {
    let spend = this.spends.get(reference);

    if (!spend) {
      try {
        const dbSpend = await prisma.spendTransaction.findUnique({
          where: { reference }
        });
        if (dbSpend) {
          spend = {
            userId: dbSpend.userId,
            reference: dbSpend.reference,
            amountUSDC: String(dbSpend.amountUSDC),
            amountNGN: dbSpend.amountNGN,
            status: dbSpend.status
          };
          this.spends.set(reference, spend);
        }
      } catch (err: any) {
        console.warn('[LedgerService] Spend lookup error:', err?.message || err);
      }
    }

    if (!spend) {
      return { reversed: false, message: `Spend transaction ${reference} not found` };
    }

    if (spend.status === 'FAILED' || spend.status === 'REVERSED') {
      return { reversed: false, message: `Spend transaction ${reference} already marked as ${spend.status}` };
    }

    spend.status = 'REVERSED';
    this.spends.set(reference, spend);

    try {
      await prisma.spendTransaction.update({
        where: { reference },
        data: { status: 'REVERSED' }
      });
    } catch (err: any) {
      console.warn('[LedgerService] Failed to update SpendTransaction status:', err?.message || err);
    }

    await this.releaseSpendLimitEntry(reference, reason);

    const amountUSDC = Number(spend.amountUSDC) || 0;
    if (amountUSDC > 0) {
      await this.creditBalanceAtomic({
        userId: spend.userId,
        amountUSDC,
        reference: `rev_${reference}`,
        type: 'DEPOSIT_CREDIT',
        metadata: {
          reference,
          reason,
          type: 'SPEND_REVERSAL',
          title: 'Bank Payout Reversal',
          subtitle: `Restored to Balance (${reason})`
        }
      });

      this.addNotification(
        spend.userId,
        'Payout Reversed — Balance Restored 🔄',
        `Your payout of ₦${spend.amountNGN || 0} (${amountUSDC.toFixed(2)} USDC) was not completed by the bank and has been refunded to your wallet.`,
        'PAYMENT_FAILED',
        { reference, reason, amountUSDC }
      );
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
      await prisma.spendTransaction.update({
        where: { reference },
        data: { status: 'SUCCESS' }
      });
    } catch (err: any) {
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

    // Record LedgerEntry in Neon DB for inter-app transfers
    if (record.metadata?.type === 'SPEND_INTER_APP') {
      const amount = Number(record.amount) || 0;
      const senderBal = this.getBalance(record.fromUserId);
      void this.createLedgerEntry({
        userId: record.fromUserId,
        type: 'SPEND_DEBIT',
        amountUSDC: amount,
        resultingBalanceUSDC: senderBal,
        referenceId: record.reference,
        metadata: JSON.stringify({
          title: record.metadata.title || 'Inter-App Transfer',
          subtitle: record.metadata.subtitle || 'Kudi Transfer',
          toUserId: record.toUserId
        })
      });

      const recipientBal = this.getBalance(record.toUserId);
      void this.createLedgerEntry({
        userId: record.toUserId,
        type: 'DEPOSIT_CREDIT',
        amountUSDC: amount,
        resultingBalanceUSDC: recipientBal,
        referenceId: `rec_${record.reference}`,
        metadata: JSON.stringify({
          title: 'Inter-App Transfer Received',
          subtitle: 'Kudi Transfer',
          fromUserId: record.fromUserId
        })
      });
    }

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

    // 1. Load in-memory transactions
    for (const tx of this.transactions.values()) {
      if (tx.fromUserId === userId || tx.toUserId === userId) {
        mergedMap.set(tx.reference, tx);
      }
    }

    // 2. Load directly from Neon PostgreSQL DB ledger entries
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

    // Pass 1: build the map from ledger entries, skipping reversal entries
    for (const entry of dbEntries) {
      if (!mergedMap.has(entry.referenceId)) {
        let meta: Record<string, any> = {};
        try {
          if (entry.metadata) meta = typeof entry.metadata === 'string' ? JSON.parse(entry.metadata) : entry.metadata;
        } catch {
          meta = {};
        }

        const type = meta.type || entry.type;
        const isReversal = type === 'CRYPTO_SEND_REVERSAL' || entry.referenceId.startsWith('rev_');

        // Reversals are internal accounting — mark the original send FAILED instead
        if (isReversal) {
          const originalRef = entry.referenceId.replace(/^rev_/, '');
          const original = mergedMap.get(originalRef);
          if (original) {
            original.metadata = { ...original.metadata, status: 'FAILED' };
            mergedMap.set(originalRef, original);
          }
          // Do NOT add a separate card for the reversal
          continue;
        }

        const isDeposit = (type === 'DEPOSIT_CREDIT' || type === 'DEPOSIT') && !isReversal;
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
            if (isDeposit) title = 'USDC Deposit';
            else if (isCryptoSend) title = `Send to ${(meta.chain || 'solana').toUpperCase()}`;
            else title = 'Bank Payout';
          }

          if (!subtitle) {
            if (isDeposit) subtitle = `${(meta.chain || 'solana').toUpperCase()} Network`;
            else if (isCryptoSend && meta.toAddress) subtitle = `${meta.toAddress.slice(0, 6)}...${meta.toAddress.slice(-4)}`;
            else subtitle = 'Bank Transfer';
          }
        }

        const txRecord: TransactionRecord = {
          fromUserId: isDeposit ? 'CHAIN_DEPOSIT' : userId,
          toUserId: isDeposit ? userId : isConvert ? 'FX_CONVERT' : (meta.toAddress || 'BANK_PAYOUT'),
          amount: isConvert && Number.isFinite(Number(meta.toAmount)) ? Number(meta.toAmount) : entry.amountUSDC,
          currency: isConvert
            ? String(meta.toAsset || 'USD').toUpperCase()
            : meta.chain === 'monad'
              ? 'AUSD'
              : 'USDC',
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

    // Pass 2: for any reversal entries, retroactively mark the original send FAILED
    for (const entry of dbEntries) {
      let meta: Record<string, any> = {};
      try {
        if (entry.metadata) meta = typeof entry.metadata === 'string' ? JSON.parse(entry.metadata) : entry.metadata;
      } catch { meta = {}; }
      const type = meta.type || entry.type;
      const isReversal = type === 'CRYPTO_SEND_REVERSAL' || entry.referenceId.startsWith('rev_');
      if (isReversal) {
        const originalRef = entry.referenceId.replace(/^rev_/, '');
        const original = mergedMap.get(originalRef);
        if (original) {
          original.metadata = { ...original.metadata, status: 'FAILED' };
          mergedMap.set(originalRef, original);
        }
      }
    }

    // Pass 3: Enrich transactions with live Withdrawal status & txHash from DB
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
    const existing = this.virtualAccounts.get(userId) || [];
    const filtered = existing.filter(a => !(a.provider === va.provider && a.accountNumber === va.accountNumber));
    filtered.push(va);
    this.virtualAccounts.set(userId, filtered);

    try {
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
        },
        create: {
          userId,
          accountNumber: va.accountNumber,
          accountName: va.accountName,
          bankName: va.bankName,
          bankCode: va.bankCode,
          currency: va.currency || 'NGN',
          provider: va.provider,
        }
      });
    } catch (err: any) {
      console.error('[LedgerService] Failed to upsert virtual account into DB:', err?.message || err);
      throw err instanceof Error ? err : new Error(String(err));
    }
  }

  public async getUserVirtualAccountsAsync(userId: string): Promise<VirtualAccountRecord[]> {
    const memAccounts = this.virtualAccounts.get(userId);
    if (memAccounts && memAccounts.length > 0) {
      return memAccounts;
    }

    try {
      const dbAccounts = await prisma.virtualAccount.findMany({
        where: { userId }
      });
      if (dbAccounts.length > 0) {
        const mapped: VirtualAccountRecord[] = dbAccounts.map(va => ({
          accountNumber: va.accountNumber,
          accountName: va.accountName,
          bankName: va.bankName,
          bankCode: va.bankCode,
          currency: va.currency,
          provider: va.provider
        }));
        this.virtualAccounts.set(userId, mapped);
        return mapped;
      }
    } catch (err: any) {
      console.warn('[LedgerService] VirtualAccount DB query warning:', err?.message || err);
    }

    return this.getUserVirtualAccounts(userId);
  }

  public getUserWallets(userId: string): Array<{ chain: string; address: string; privyWalletId?: string; metadata?: Record<string, any> }> | undefined {
    const user = this.users.get(userId);
    return user?.wallets;
  }

  public setUserWallets(userId: string, wallets: Array<{ chain: string; address: string; privyWalletId?: string; metadata?: Record<string, any> }>): void {
    const user = this.users.get(userId);
    if (user) {
      user.wallets = wallets;
      this.users.set(userId, user);

      for (const w of wallets) {
        if (!w.address) continue;
        void this.syncWalletToDb(userId, { chain: w.chain, address: w.address, tokenAddress: w.metadata?.tokenAddress, metadata: w.metadata });
      }
    }
  }

  public saveUserPushToken(userId: string, token: string): void {
    const user = this.users.get(userId);
    if (user) {
      user.expoPushToken = token;
      this.users.set(userId, user);
    }

    // Always persist directly to Postgres even if in-memory cache isn't hydrated yet
    prisma.user.update({
      where: { id: userId },
      data: { expoPushToken: token }
    }).catch((err: any) => {
      console.warn(`[LedgerService] ⚠️ Save push token for ${userId} failed:`, err?.message || err);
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
    return Array.from(this.users.values());
  }

  public creditUserBalance(userId: string, amountUSDC: number, reference: string, metadata?: Record<string, any>): number {
    const current = this.getBalance(userId);
    const newBal = current + amountUSDC;
    this.setBalance(userId, newBal);

    const refId = reference || `dep_${Date.now()}`;
    const amountNGN = typeof metadata?.amountNGN === 'number' && metadata.amountNGN > 0
      ? metadata.amountNGN
      : undefined;
    const tokenSymbol = typeof metadata?.tokenSymbol === 'string' && metadata.tokenSymbol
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

    // Dispatch Expo Push notification for every deposit (fiat or crypto)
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
          newBalance: newBal
        });
      })
      .catch((err: any) => {
        console.warn(`[LedgerService] Deposit push notification warning for ${userId}:`, err?.message || err);
      });

    // Save directly to Neon DB (raw SQL to bypass enum type mismatch)
    void this.createLedgerEntry({
      userId,
      type: 'DEPOSIT_CREDIT',
      amountUSDC,
      resultingBalanceUSDC: newBal,
      referenceId: refId,
      metadata: metadata ? JSON.stringify(metadata) : null
    });

    return newBal;
  }

  /**
   * Notifications are read from Neon (the worker writes rows directly there),
   * and the in-memory cache is refreshed as a side effect so legacy in-memory
   * paths stay warm. DB is the single source of truth for read/unread state.
   */
  public async getUserNotifications(userId: string): Promise<NotificationRecord[]> {
    try {
      const rows = await prisma.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' }
      });
      const records: NotificationRecord[] = rows.map(n => ({
        id: n.id,
        userId: n.userId,
        title: n.title,
        body: n.body,
        type: n.type,
        read: n.read,
        createdAt: n.createdAt.toISOString(),
        data: n.data ? JSON.parse(n.data) : undefined
      }));
      this.notifications.set(userId, records);
      return records;
    } catch (err: any) {
      console.warn('[LedgerService] DB getUserNotifications fallback warning:', err?.message);
      const list = this.notifications.get(userId) || [];
      return [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
  }

  public addNotification(userId: string, title: string, body: string, type: string = 'SYSTEM', data?: Record<string, any>): NotificationRecord {
    const list = this.notifications.get(userId) || [];
    const item: NotificationRecord = {
      id: `noti_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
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

    // Save directly to Neon DB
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
      // updateMany: no-op (count 0) instead of throwing when the id is unknown
      // to this instance (e.g. row created by the worker, different replica).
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

  public async createWithdrawal(params: {
    reference: string;
    userId: string;
    amountUSDC: number;
    feeUSDC?: number;
    toAddress: string;
    chain: string;
    dailyLimit?: { amountNGN: number; limitNGN: number; sourceType?: string; metadata?: Record<string, any> };
  }): Promise<CryptoWithdrawal> {
    const now = new Date().toISOString();
    // The platform fee (USDC -> treasury) is deducted on-chain alongside the send
    // amount, so the ledger debit must include it or the balance drifts upward.
    const feeUSDC = Number.isFinite(params.feeUSDC) ? Number(params.feeUSDC) : 0.01;
    const totalDebitUSDC = Math.round((params.amountUSDC + feeUSDC) * 1e6) / 1e6;
    const withdrawal: CryptoWithdrawal = {
      id: `wd_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ...params,
      chain: params.chain as CryptoWithdrawal['chain'],
      feeUSDC,
      status: WithdrawalStatus.PENDING,
      createdAt: now,
      updatedAt: now
    };

    this.withdrawals.set(params.reference, withdrawal);
    void this.persistWithdrawal(withdrawal);

    const newBalance = await this.debitBalanceAtomic({
      userId: params.userId,
      amountUSDC: totalDebitUSDC,
      reference: params.reference,
      type: 'SPEND_DEBIT',
      metadata: {
        ...withdrawal,
        type: 'CRYPTO_SEND_DEBIT',
        title: `Send to ${params.chain.toUpperCase()}`,
        subtitle: `${params.toAddress.slice(0, 6)}...${params.toAddress.slice(-4)}`,
        amountNGN: params.dailyLimit?.amountNGN,
        feeUSDC,
        totalDebitUSDC
      },
      dailyLimit: params.dailyLimit
    });

    this.recordTransaction({
      fromUserId: params.userId,
      toUserId: `onchain_${params.chain}_${params.toAddress.slice(0, 8)}`,
      amount: params.amountUSDC.toFixed(2),
      currency: params.chain === 'monad' ? 'AUSD' : 'USDC',
      reference: params.reference,
      timestamp: now,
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

  public rollbackWithdrawal(reference: string, userId: string, amountUSDC: number): void {
    this.updateWithdrawal(reference, {
      status: WithdrawalStatus.FAILED,
      failureReason: 'Balance restored after broadcast failure'
    });

    this.addNotification(
      userId,
      'Crypto Send Failed ❌',
      `Your send of ${amountUSDC.toFixed(2)} USDC failed. Your balance has been restored.`,
      'PAYMENT_FAILED',
      { reference, amountUSDC }
    );

    void this.creditBalanceAtomic({
      userId,
      amountUSDC,
      reference: `rev_${reference}`,
      type: 'DEPOSIT_CREDIT',
      metadata: {
        reference,
        reason: 'BROADCAST_FAILURE',
        type: 'CRYPTO_SEND_REVERSAL',
        title: 'Crypto Send Reversal',
        subtitle: 'Restored to Balance'
      }
    }).then(() => {
      console.log(`[LedgerService] 🔄 Rolled back ${amountUSDC} USDC for withdrawal ${reference} — balance restored for ${userId}`);
    }).catch((err) => {
      console.error(`[LedgerService] Critical rollback failure for ${reference}:`, err?.message || err);
    });
  }
}
