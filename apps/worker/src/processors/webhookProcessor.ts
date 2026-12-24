import { prisma } from '@kudi/database';
import { safeParseMetadata } from '../lib/helpers';
import { createInAppAndPushNotification } from '../lib/notifications';

export type WebhookProvider =
  | 'monnify'
  | 'squad'
  | 'bachs'
  | 'bridge'
  | 'bvnk'
  | 'clear_junction'
  | 'privy';

export interface WebhookJobPayload {
  provider: WebhookProvider;
  eventId: string;
  eventType: string;
  data: Record<string, any>;
  timestamp: string;
}

const VALID_PROVIDERS: ReadonlySet<string> = new Set<WebhookProvider>([
  'monnify',
  'squad',
  'bachs',
  'bridge',
  'bvnk',
  'clear_junction',
  'privy'
]);

export class WebhookProcessor {
  public async processJob(job: WebhookJobPayload): Promise<{ success: boolean; message: string; duplicate?: boolean }> {
    if (!job || !VALID_PROVIDERS.has(job.provider)) {
      const unknownProvider = String((job as { provider?: unknown })?.provider ?? 'unknown');
      console.warn(`[WebhookProcessor] ⚠️ Rejecting unsupported webhook provider: ${unknownProvider}`);
      return { success: false, message: `Unsupported webhook provider: ${unknownProvider}` };
    }

    const eventId = (job.eventId || '').trim();
    if (!eventId) {
      throw new Error(`[WebhookProcessor] Missing eventId for ${job.provider} webhook (${job.eventType})`);
    }

    const idempotencyKey = `${job.provider}:${eventId}`;

    // Durable Postgres idempotency via ProcessedWebhook unique constraint (survives worker restarts & replicas)
    const inserted = await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO "ProcessedWebhook" (id, provider, "eventId", "idempotencyKey", "eventType", payload, "createdAt")
      VALUES (
        gen_random_uuid(),
        ${job.provider},
        ${eventId},
        ${idempotencyKey},
        ${job.eventType || null},
        ${JSON.stringify(job.data ?? {})},
        NOW()
      )
      ON CONFLICT DO NOTHING
      RETURNING id
    `;

    if (inserted.length === 0) {
      console.log(`ℹ️ [WebhookProcessor] Duplicate webhook event skipped: ${idempotencyKey}`);
      return { success: true, duplicate: true, message: 'Duplicate event skipped' };
    }

    const reservedId = inserted[0].id;
    console.log(`⚡ [WebhookProcessor] Processing ${job.provider} webhook (${job.eventType || 'unknown'}) [${eventId}]`);

    try {
      switch (job.provider) {
        case 'monnify':
          await this.handleMonnifyWebhook(job.eventType, job.data, eventId);
          break;
        case 'squad':
          await this.handleSquadWebhook(job.eventType, job.data, eventId);
          break;
        case 'bachs':
          await this.handleBachsWebhook(job.eventType, job.data, eventId);
          break;
        case 'bridge':
        case 'bvnk':
        case 'clear_junction':
          await this.handleGlobalFiatWebhook(job.provider, job.eventType, job.data, eventId);
          break;
        case 'privy':
          await this.handlePrivyWebhook(job.eventType, job.data);
          break;
      }

      return { success: true, message: `Successfully processed ${job.provider} webhook` };
    } catch (err: unknown) {
      // Release reservation on transient error so BullMQ retry can reprocess cleanly
      try {
        await prisma.$executeRaw`DELETE FROM "ProcessedWebhook" WHERE id = ${reservedId}`;
      } catch {
        // Ignore cleanup failure
      }
      throw err;
    }
  }

  private async resolveFiatToUsdcRate(currency: string): Promise<number> {
    const code = currency.toUpperCase();
    if (code === 'USD' || code === 'USDC' || code === 'USDT') return 1;

    if (code === 'NGN') {
      const latest = await prisma.rateFeedLog.findFirst({
        orderBy: { createdAt: 'desc' }
      });
      if (latest && Number(latest.blendedRate) > 0) {
        return Number(latest.blendedRate);
      }
      throw new Error('Cannot credit NGN deposit: no live NGN rate available in RateFeedLog');
    }

    if (code === 'EUR' || code === 'GBP') {
      const row = await prisma.appConfig.findUnique({ where: { key: 'fx_cross_rates' } });
      const parsed = safeParseMetadata(row?.value);
      const ratePerUsd = Number(parsed?.[code]);
      if (Number.isFinite(ratePerUsd) && ratePerUsd > 0) {
        return ratePerUsd;
      }
      throw new Error(`Cannot credit ${code} deposit: no live ${code} cross-rate available in AppConfig(fx_cross_rates)`);
    }

    throw new Error(`Unsupported fiat settlement currency: ${currency}`);
  }

  private async creditFiatDeposit(params: {
    provider: string;
    reference: string;
    accountNumber?: string;
    userId?: string;
    amountFiat: number;
    currency: string;
    senderRemarks?: string;
    metadata?: Record<string, unknown>;
  }): Promise<void> {
    if (!Number.isFinite(params.amountFiat) || params.amountFiat <= 0) {
      console.warn(`[WebhookProcessor] Skipping non-positive ${params.provider} deposit amount: ${params.amountFiat}`);
      return;
    }

    let targetUserId = params.userId?.trim() || undefined;
    if (!targetUserId && params.accountNumber) {
      const va = await prisma.virtualAccount.findFirst({
        where: { accountNumber: params.accountNumber },
        select: { userId: true }
      });
      targetUserId = va?.userId;
    }

    if (!targetUserId) {
      console.warn(
        `[WebhookProcessor] ⚠️ Could not resolve user for ${params.provider} deposit ref=${params.reference} (account=${params.accountNumber || 'none'})`
      );
      return;
    }

    const currency = params.currency.toUpperCase();
    const ratePerUsd = await this.resolveFiatToUsdcRate(currency);
    const amountUSDC = Math.round((params.amountFiat / ratePerUsd) * 1e6) / 1e6;
    if (!Number.isFinite(amountUSDC) || amountUSDC <= 0) return;

    const ledgerRef = `${params.provider.toUpperCase()}_WH_${params.reference}`;
    let credited = false;
    let newBalanceUSDC = 0;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "LedgerEntry"
        WHERE type = 'DEPOSIT_CREDIT' AND "referenceId" = ${ledgerRef}
        LIMIT 1
      `;
      if (existing.length > 0) return;

      const latestLedger = await tx.$queryRaw<Array<{ resultingBalanceUSDC: number }>>`
        SELECT "resultingBalanceUSDC"
        FROM "LedgerEntry"
        WHERE "userId" = ${targetUserId}
        ORDER BY "createdAt" DESC
        LIMIT 1
      `;
      const initialBalance = latestLedger.length ? Number(latestLedger[0].resultingBalanceUSDC) : 0;

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${targetUserId}, 'USDC', ${initialBalance}, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO NOTHING
      `;

      const balRows = await tx.$queryRaw<Array<{ availableUSDC: number }>>`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${targetUserId} AND asset = 'USDC'
        FOR UPDATE
      `;
      const currentBal = balRows.length ? Number(balRows[0].availableUSDC) : initialBalance;
      newBalanceUSDC = Math.round((currentBal + amountUSDC) * 1e6) / 1e6;

      await tx.$executeRaw`
        UPDATE "BalanceAccount"
        SET "availableUSDC" = ${newBalanceUSDC}, version = version + 1, "updatedAt" = NOW()
        WHERE "userId" = ${targetUserId} AND asset = 'USDC'
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${targetUserId},
          'DEPOSIT_CREDIT',
          ${amountUSDC},
          ${newBalanceUSDC},
          ${ledgerRef},
          ${JSON.stringify({
            type: `${currency}_VIRTUAL_ACCOUNT_DEPOSIT`,
            provider: params.provider.toUpperCase(),
            accountNumber: params.accountNumber,
            currency,
            amountFiat: params.amountFiat,
            ratePerUsd,
            senderRemarks: params.senderRemarks,
            ...(params.metadata || {})
          })},
          NOW()
        )
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      credited = true;
    });

    if (!credited) return;

    console.log(
      `✅ [WebhookProcessor] Credited +$${amountUSDC.toFixed(2)} USDC (${params.amountFiat} ${currency}) to user ${targetUserId} via ${params.provider} (ref: ${ledgerRef})`
    );

    await createInAppAndPushNotification({
      userId: targetUserId,
      title: 'Deposit Received 💰',
      body: `You received ${params.amountFiat.toLocaleString()} ${currency} ($${amountUSDC.toFixed(2)} USDC) into your Kudi wallet.`,
      type: 'PAYMENT_RECEIVED',
      data: {
        type: 'DEPOSIT_RECEIVED',
        depositKind: 'fiat',
        provider: params.provider,
        currency,
        amountFiat: params.amountFiat,
        amountUSDC,
        reference: ledgerRef,
        route: '/(tabs)/history'
      }
    });
  }

  private async confirmSpendTransaction(reference: string, providerReference?: string): Promise<void> {
    if (!reference) return;

    const updated = await prisma.$queryRaw<
      Array<{ id: string; userId: string; reference: string; amountNGN: number; currency: string; recipientAccountName: string }>
    >`
      UPDATE "SpendTransaction"
      SET status = 'SUCCESS',
          "providerReference" = COALESCE(${providerReference ?? null}, "providerReference"),
          "updatedAt" = NOW()
      WHERE (reference = ${reference} OR "providerReference" = ${reference})
        AND status IN ('PENDING', 'PROCESSING')
      RETURNING id, "userId", reference, "amountNGN", currency, "recipientAccountName"
    `;

    const row = updated[0];
    if (!row) return;

    console.log(`✅ [WebhookProcessor] Confirmed SpendTransaction ${row.reference}`);

    await createInAppAndPushNotification({
      userId: row.userId,
      title: 'Payout Completed 🚀',
      body: `Successfully sent ${Number(row.amountNGN).toLocaleString()} ${row.currency} to ${row.recipientAccountName}.`,
      type: 'SPEND_COMPLETED',
      data: {
        type: 'SPEND_COMPLETED',
        reference: row.reference,
        amountNGN: Number(row.amountNGN),
        currency: row.currency,
        recipientAccountName: row.recipientAccountName,
        route: '/(tabs)/history'
      }
    });
  }

  private async reverseSpendTransaction(reference: string, reason: string): Promise<void> {
    if (!reference) return;

    let reversedTx: {
      userId: string;
      reference: string;
      amountUSDC: number;
      amountNGN: number;
      currency: string;
    } | null = null;

    await prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<
        Array<{ id: string; userId: string; reference: string; amountUSDC: number; amountNGN: number; currency: string; status: string }>
      >`
        SELECT id, "userId", reference, "amountUSDC", "amountNGN", currency, status
        FROM "SpendTransaction"
        WHERE reference = ${reference} OR "providerReference" = ${reference}
        LIMIT 1
        FOR UPDATE
      `;
      const spend = rows[0];
      if (!spend || spend.status === 'REVERSED' || spend.status === 'SUCCESS') {
        return;
      }

      const revRef = `rev_${spend.reference}`;
      const existingRev = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "LedgerEntry"
        WHERE type = 'SPEND_REVERSAL' AND "referenceId" = ${revRef}
        LIMIT 1
      `;
      if (existingRev.length > 0) {
        return;
      }

      await tx.$executeRaw`
        UPDATE "SpendTransaction"
        SET status = 'REVERSED',
            "failureReason" = ${reason},
            "updatedAt" = NOW()
        WHERE id = ${spend.id}
      `;

      const amountUSDC = Number(spend.amountUSDC);
      const balRows = await tx.$queryRaw<Array<{ availableUSDC: number }>>`
        SELECT "availableUSDC"
        FROM "BalanceAccount"
        WHERE "userId" = ${spend.userId} AND asset = 'USDC'
        FOR UPDATE
      `;
      const currentBal = balRows.length ? Number(balRows[0].availableUSDC) : 0;
      const restoredBal = Math.round((currentBal + amountUSDC) * 1e6) / 1e6;

      await tx.$executeRaw`
        INSERT INTO "BalanceAccount" (id, "userId", asset, "availableUSDC", "reservedUSDC", version, "createdAt", "updatedAt")
        VALUES (gen_random_uuid(), ${spend.userId}, 'USDC', ${restoredBal}, 0, 0, NOW(), NOW())
        ON CONFLICT ("userId", asset) DO UPDATE SET
          "availableUSDC" = ${restoredBal},
          version = "BalanceAccount".version + 1,
          "updatedAt" = NOW()
      `;

      await tx.$executeRaw`
        INSERT INTO "LedgerEntry" (id, "userId", type, "amountUSDC", "resultingBalanceUSDC", "referenceId", metadata, "createdAt")
        VALUES (
          gen_random_uuid(),
          ${spend.userId},
          'SPEND_REVERSAL',
          ${amountUSDC},
          ${restoredBal},
          ${revRef},
          ${JSON.stringify({ reference: spend.reference, reason, type: 'PAYOUT_REVERSAL' })},
          NOW()
        )
        ON CONFLICT (type, "referenceId") DO NOTHING
      `;

      await tx.$executeRaw`
        UPDATE "SpendLimitEntry"
        SET status = 'RELEASED',
            "releasedAt" = NOW(),
            "releaseReason" = ${reason},
            "updatedAt" = NOW()
        WHERE reference = ${spend.reference}
          AND status = 'APPLIED'
      `;

      reversedTx = {
        userId: spend.userId,
        reference: spend.reference,
        amountUSDC,
        amountNGN: Number(spend.amountNGN),
        currency: spend.currency
      };
    });

    if (!reversedTx) return;
    const finalized = reversedTx as {
      userId: string;
      reference: string;
      amountUSDC: number;
      amountNGN: number;
      currency: string;
    };

    console.warn(`↩️ [WebhookProcessor] Reversed SpendTransaction ${finalized.reference}: ${reason}`);

    await createInAppAndPushNotification({
      userId: finalized.userId,
      title: 'Payout Reversed ↩️',
      body: `Your payout of ${finalized.amountNGN.toLocaleString()} ${finalized.currency} could not be completed and $${finalized.amountUSDC.toFixed(2)} USDC was refunded to your balance.`,
      type: 'SPEND_REVERSED',
      data: {
        type: 'SPEND_REVERSED',
        reference: finalized.reference,
        amountUSDC: finalized.amountUSDC,
        reason,
        route: '/(tabs)/history'
      }
    });
  }

  private async handleMonnifyWebhook(eventType: string, data: Record<string, any>, eventId: string): Promise<void> {
    const normalized = (eventType || '').toUpperCase();
    const reference = String(data.paymentReference || data.transactionReference || data.reference || eventId);

    if (
      normalized === 'SUCCESSFUL_TRANSACTION' ||
      normalized === 'COLLECTION.SUCCEEDED' ||
      normalized === 'VIRTUAL_ACCOUNT.CREDIT'
    ) {
      const amountNGN = Number(data.amountPaid ?? data.settlementAmount ?? data.amount ?? 0);
      const accountNumber =
        data.destinationAccountInformation?.accountNumber ||
        data.accountDetails?.accountNumber ||
        data.accountNumber;
      const customerRef = String(data.product?.reference || data.customer?.reference || '');
      const userId = customerRef.startsWith('KUDI_VA_') ? customerRef.replace('KUDI_VA_', '') : undefined;

      await this.creditFiatDeposit({
        provider: 'monnify',
        reference,
        accountNumber,
        userId,
        amountFiat: amountNGN,
        currency: String(data.currency || 'NGN'),
        senderRemarks: data.paymentDescription || data.sourceAccountInformation?.accountName,
        metadata: { transactionReference: data.transactionReference }
      });
      return;
    }

    if (normalized === 'SUCCESSFUL_DISBURSEMENT' || normalized === 'DISBURSEMENT.SUCCESS') {
      await this.confirmSpendTransaction(reference, data.transactionReference);
      return;
    }

    if (
      normalized === 'FAILED_DISBURSEMENT' ||
      normalized === 'REVERSED_DISBURSEMENT' ||
      normalized === 'DISBURSEMENT.FAILED'
    ) {
      const reason = String(data.transactionDescription || data.failureReason || 'Monnify disbursement failed');
      await this.reverseSpendTransaction(reference, reason);
    }
  }

  private async handleSquadWebhook(eventType: string, data: Record<string, any>, eventId: string): Promise<void> {
    const normalized = (eventType || '').toLowerCase();
    const reference = String(data.transaction_reference || data.transaction_ref || data.reference || eventId);

    if (
      normalized === 'virtual_account.deposit' ||
      normalized === 'virtual-account.credit' ||
      normalized === 'charge.success' ||
      normalized === 'charge_successful' ||
      data.transaction_indicator === 'C'
    ) {
      const accountNumber = data.virtual_account_number || data.account_number;
      const amountNGN = data.principal_amount
        ? parseFloat(String(data.principal_amount))
        : data.settled_amount
          ? parseFloat(String(data.settled_amount))
          : Number(data.amount || 0) / 100;
      const custId = typeof data.customer_identifier === 'string' ? data.customer_identifier : '';
      const userId = custId.startsWith('KUDI_VA_') ? custId.replace('KUDI_VA_', '') : undefined;

      await this.creditFiatDeposit({
        provider: 'squad',
        reference,
        accountNumber,
        userId,
        amountFiat: amountNGN,
        currency: String(data.currency || 'NGN'),
        senderRemarks: data.remarks || data.sender_name
      });
      return;
    }

    if (normalized === 'transfer_successful' || normalized === 'payout.success') {
      await this.confirmSpendTransaction(reference, data.transaction_reference);
      return;
    }

    if (normalized === 'transfer_failed' || normalized === 'payout.failed') {
      const reason = String(data.message || data.remark || 'Squad transfer failed');
      await this.reverseSpendTransaction(reference, reason);
    }
  }

  private async handleBachsWebhook(eventType: string, data: Record<string, any>, eventId: string): Promise<void> {
    const normalized = (eventType || '').toLowerCase();
    const reference = String(data.reference || data.id || eventId);

    if (normalized === 'collection.succeeded') {
      const bankTransfer = data.payment_method_details?.bank_transfer;
      const vaAccountNumber = bankTransfer?.virtual_account?.account_number || data.account_number;
      const amountFiat =
        data.fee_bearer === 'merchant' && data.settlement_amount
          ? parseFloat(String(data.settlement_amount))
          : parseFloat(String(data.amount || 0));

      await this.creditFiatDeposit({
        provider: 'bachs',
        reference,
        accountNumber: vaAccountNumber,
        amountFiat,
        currency: String(data.settlement_currency || data.currency || 'NGN'),
        senderRemarks: bankTransfer?.sender_name
          ? `${bankTransfer.sender_name}${bankTransfer.sender_bank ? ` (${bankTransfer.sender_bank})` : ''}`
          : undefined
      });
      return;
    }

    if (normalized === 'payout.paid' || normalized === 'payout.succeeded') {
      await this.confirmSpendTransaction(reference, data.id);
      return;
    }

    if (normalized === 'payout.failed') {
      const reason = String(data.failure_reason || 'Bachs payout failed');
      await this.reverseSpendTransaction(reference, reason);
    }
  }

  private async handleGlobalFiatWebhook(
    provider: 'bridge' | 'bvnk' | 'clear_junction',
    eventType: string,
    data: Record<string, any>,
    eventId: string
  ): Promise<void> {
    const normalized = (eventType || '').toLowerCase();
    const reference = String(data.reference || data.clientOrder || data.orderReference || data.id || eventId);

    const isDepositEvent =
      normalized.includes('deposit') ||
      normalized.includes('payin') ||
      normalized.includes('credit') ||
      normalized.includes('payment.received') ||
      normalized.includes('virtual_account');

    if (isDepositEvent && !normalized.includes('failed')) {
      const amountFiat = Number(data.amount ?? data.settledAmount ?? data.amountFiat ?? 0);
      const currency = String(data.currency || data.sourceCurrency || 'USD').toUpperCase();
      const accountNumber =
        data.accountNumber ||
        data.iban ||
        data.virtualAccountNumber ||
        data.destination?.account_number ||
        data.destination?.iban;

      await this.creditFiatDeposit({
        provider,
        reference,
        accountNumber,
        userId: typeof data.userId === 'string' ? data.userId : undefined,
        amountFiat,
        currency,
        senderRemarks: data.senderName || data.remitterName
      });
      return;
    }

    if (
      normalized.includes('payout.completed') ||
      normalized.includes('payout.paid') ||
      normalized.includes('payout.settled') ||
      normalized.includes('transfer.completed')
    ) {
      await this.confirmSpendTransaction(reference, data.providerReference || data.id);
      return;
    }

    if (
      normalized.includes('payout.failed') ||
      normalized.includes('payout.rejected') ||
      normalized.includes('transfer.failed')
    ) {
      const reason = String(data.failureReason || data.message || `${provider} payout failed`);
      await this.reverseSpendTransaction(reference, reason);
    }
  }

  private async handlePrivyWebhook(eventType: string, data: Record<string, any>): Promise<void> {
    const userObj = data.user && typeof data.user === 'object' ? data.user : data;
    const privyUserId = typeof userObj?.id === 'string' ? userObj.id.trim() : '';
    if (!privyUserId) {
      console.warn(`[WebhookProcessor] Privy webhook (${eventType}) missing user.id — skipping.`);
      return;
    }

    const email =
      typeof userObj?.email?.address === 'string'
        ? userObj.email.address.trim().toLowerCase()
        : typeof userObj?.email === 'string'
          ? userObj.email.trim().toLowerCase()
          : undefined;
    const phoneNumber =
      typeof userObj?.phone?.number === 'string'
        ? userObj.phone.number.trim()
        : typeof userObj?.phoneNumber === 'string'
          ? userObj.phoneNumber.trim()
          : undefined;

    const existing = await prisma.user.findFirst({
      where: {
        OR: [
          { privyUserId },
          ...(email ? [{ email }] : []),
          ...(phoneNumber ? [{ phoneNumber }] : [])
        ]
      }
    });

    if (existing) {
      await prisma.user.update({
        where: { id: existing.id },
        data: {
          privyUserId,
          ...(email && !existing.email ? { email } : {}),
          ...(phoneNumber && !existing.phoneNumber ? { phoneNumber } : {})
        }
      });
      console.log(`✅ [WebhookProcessor] Synced existing user ${existing.id} with Privy ID ${privyUserId}`);
      return;
    }

    if (eventType === 'user.created' || eventType === 'user.updated' || eventType === 'user.linked_account') {
      const created = await prisma.user.create({
        data: {
          privyUserId,
          email: email || null,
          phoneNumber: phoneNumber || null
        }
      });
      console.log(`✅ [WebhookProcessor] Created user ${created.id} from Privy webhook (${privyUserId})`);
    }
  }
}
