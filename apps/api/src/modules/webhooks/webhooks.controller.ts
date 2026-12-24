import { FastifyReply, FastifyRequest } from 'fastify';
import crypto from 'crypto';
import type { Server as SocketIOServer } from 'socket.io';
import { prisma } from '@kudi/database';
import { KYCStatus, KYCTier, type WalletAssetCode } from '@kudi/types';
import type { PaymentProviderRegistry } from '@kudi/payment-providers';
import { LedgerService } from '../../services/ledgerService';
import { RateService } from '../../services/rateService';
import { provisionVirtualAccountForExistingKyc } from '../../lib/identityVerification';
import { sendPushNotification } from '../../lib/notifications';
import { sendTransactionalEmail } from '../../services/emailService';
import { successResponse, errorResponse } from '../../utils/response';

const GLOBAL_FIAT_CURRENCIES = new Set<WalletAssetCode>(['USD', 'GBP', 'EUR']);

export class WebhooksController {
  constructor(
    private ledgerService: LedgerService,
    private rateService?: RateService,
    private io?: SocketIOServer,
    private paymentRegistry?: PaymentProviderRegistry
  ) {}

  private timingSafeEquals(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf-8');
    const bufB = Buffer.from(b, 'utf-8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
  }

  private verifyHmacSignature(
    payload: string,
    signatureHeader: string | undefined,
    secretKey: string,
    algorithm: 'sha512' | 'sha256' | 'sha1' = 'sha512',
    encoding: 'hex' | 'base64' = 'hex'
  ): boolean {
    if (!secretKey) {
      if (process.env.NODE_ENV === 'production') {
        console.error('[Webhook] Secret not configured — rejecting webhook in production');
        return false;
      }
      console.warn('[Webhook] Secret key not configured — operating in development verification mode');
      return true;
    }
    if (!signatureHeader) {
      return false;
    }

    const cleanedSig = signatureHeader.trim().replace(/^(sha256=|sha512=|sha1=)/i, '');
    const computedSignature = crypto
      .createHmac(algorithm, secretKey)
      .update(payload)
      .digest(encoding);

    return (
      this.timingSafeEquals(computedSignature, cleanedSig) ||
      this.timingSafeEquals(computedSignature.toLowerCase(), cleanedSig.toLowerCase())
    );
  }

  private verifyBachsSignature(request: FastifyRequest, rawBody: string, secret: string): boolean {
    if (!secret) {
      if (process.env.NODE_ENV === 'production') {
        console.error('BACHS_WEBHOOK_SIGNING_SECRET not configured - rejecting Bachs webhook in production');
        return false;
      }
      console.warn('[Webhook] BACHS_WEBHOOK_SIGNING_SECRET not configured — development verification mode');
      return true;
    }
    if (!rawBody) {
      return false;
    }

    const v2 = request.headers['x-bachs-signature-v2'] as string | undefined;
    const legacySignature = request.headers['x-bachs-signature'] as string | undefined;
    const timestampHeader = request.headers['x-bachs-timestamp'] as string | undefined;

    let timestamp: number;
    let candidates: string[];

    if (v2) {
      const parts = v2.split(',').map((p) => p.trim()).filter(Boolean);
      const tPart = parts.find((p) => p.startsWith('t='));
      if (!tPart) return false;
      timestamp = parseInt(tPart.slice(2), 10);
      candidates = parts.filter((p) => p.startsWith('v1=')).map((p) => p.slice(3));
    } else if (legacySignature && timestampHeader) {
      timestamp = parseInt(timestampHeader, 10);
      candidates = [legacySignature];
    } else {
      return false;
    }

    if (!Number.isFinite(timestamp) || candidates.length === 0) return false;
    if (Math.abs(Date.now() / 1000 - timestamp) > 300) return false;

    const expected = crypto
      .createHmac('sha256', secret)
      .update(`${timestamp}.${rawBody}`, 'utf-8')
      .digest('hex');

    return candidates.some((c) => this.timingSafeEquals(expected, c));
  }

  private getRawBody(request: FastifyRequest): string {
    return request.rawBody ?? JSON.stringify(request.body ?? {});
  }

  /**
   * Reserves a webhook event idempotently.
   * - Never bypasses idempotency when eventId is absent (falls back to SHA-256 of rawBody).
   * - Keys on `${provider}:${eventType}:${eventId}` so lifecycle transitions
   *   (e.g. `payout.created` -> `payout.paid` / `payout.failed`) for the same reference
   *   are never dropped as duplicates.
   */
  private async reserveWebhookEvent(
    provider: string,
    rawEventId: string | undefined,
    eventType: string | undefined,
    payload: unknown,
    rawBody?: string
  ): Promise<boolean> {
    const normalizedType = String(eventType || 'event').trim().toLowerCase() || 'event';
    const trimmedId = typeof rawEventId === 'string' ? rawEventId.trim() : '';
    const baseEventId =
      trimmedId ||
      crypto
        .createHash('sha256')
        .update(rawBody || JSON.stringify(payload ?? {}))
        .digest('hex');

    const compositeEventId = `${normalizedType}:${baseEventId}`;
    const idempotencyKey = `${provider}:${compositeEventId}`;

    try {
      await prisma.processedWebhook.create({
        data: {
          provider,
          eventId: compositeEventId,
          idempotencyKey,
          eventType: normalizedType,
          payload: JSON.stringify({ eventType: normalizedType, reference: baseEventId })
        }
      });
      return true;
    } catch (err: any) {
      if (err?.code === 'P2002') {
        console.log(`[Webhook] Duplicate event skipped: ${idempotencyKey}`);
        return false;
      }
      throw err;
    }
  }

  private async getLiveNgnRate(): Promise<number> {
    if (this.rateService) {
      return this.rateService.ensureFreshRate();
    }
    return 1500;
  }

  private async creditGlobalVirtualAccountDeposit(params: {
    provider: string;
    reference: string;
    currency: string;
    amount: number;
    accountNumber?: string;
    iban?: string;
    externalAccountId?: string;
    userId?: string;
  }): Promise<boolean> {
    const currency = params.currency.trim().toUpperCase() as WalletAssetCode;
    if (!GLOBAL_FIAT_CURRENCIES.has(currency) || !Number.isFinite(params.amount) || params.amount <= 0) {
      return false;
    }

    let targetUserId = params.userId;
    if (!targetUserId && (params.accountNumber || params.iban)) {
      const va = await prisma.virtualAccount.findFirst({
        where: {
          OR: [
            ...(params.accountNumber ? [{ accountNumber: params.accountNumber }] : []),
            ...(params.iban ? [{ iban: params.iban }] : []),
          ],
        },
        select: { userId: true },
      });
      if (va) targetUserId = va.userId;
    }

    if (!targetUserId && params.externalAccountId) {
      const va = await prisma.virtualAccount.findFirst({
        where: {
          currency,
          metadata: { contains: params.externalAccountId },
        },
        select: { userId: true },
      });
      if (va) targetUserId = va.userId;
    }

    if (!targetUserId) {
      console.warn(`[${params.provider} Webhook] Could not match global VA deposit ${params.reference} (${currency}) to a user`);
      return false;
    }

    const refId = `${params.provider.toUpperCase()}_WH_${params.reference}`;
    const newBalance = await this.ledgerService.creditAssetAsync(
      targetUserId,
      currency,
      params.amount,
      refId,
      {
        type: 'GLOBAL_VIRTUAL_ACCOUNT_DEPOSIT',
        provider: params.provider.toUpperCase(),
        currency,
        amount: params.amount,
        accountNumber: params.accountNumber || params.iban,
      }
    );

    this.ledgerService.addNotification(
      targetUserId,
      `${currency} Deposit Received`,
      `You received ${currency} ${params.amount.toFixed(2)} into your Kudi ${currency} account.`,
      'PAYMENT_RECEIVED',
      { currency, amount: params.amount, provider: params.provider.toUpperCase(), reference: refId, newBalance }
    );

    if (this.io) {
      this.io.to(targetUserId).emit('deposit:received', {
        currency,
        amount: params.amount,
        newBalance,
        provider: params.provider.toUpperCase(),
        reference: refId,
      });
    }

    void this.ledgerService.getUserPushTokenAsync(targetUserId).then((token) => {
      if (!token) return;
      return sendPushNotification(token, 'DEPOSIT_RECEIVED', {
        currency,
        fiatAmount: params.amount,
        provider: params.provider.toUpperCase(),
        reference: refId,
      });
    }).catch(() => {});

    console.log(`[${params.provider} Webhook] Credited user ${targetUserId} with ${currency} ${params.amount.toFixed(2)}`);
    return true;
  }

  private async handleKycWebhookOutcome(params: {
    userId: string;
    provider: 'DOJAH' | 'SUMSUB';
    approved: boolean;
    tier?: KYCTier;
    fullName?: string;
    reason?: string;
  }): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: params.userId },
      select: { id: true, email: true, phoneNumber: true, fullName: true, kycTier: true, status: true },
    });
    if (!user || user.status === 'DELETED') return;

    if (params.approved) {
      const nextTier = params.tier || KYCTier.TIER_2;
      const verifiedName = (params.fullName || user.fullName || 'Kudi User').trim();
      await prisma.user.update({
        where: { id: user.id },
        data: {
          kycStatus: KYCStatus.VERIFIED,
          kycTier: nextTier,
          kycMethod: params.provider,
          kycRejectionReason: null,
          fullName: verifiedName,
        },
      });
      await this.ledgerService.refreshUserCache(user.id);

      // Provision NGN VA automatically if user does not yet have one
      const existingVas = await this.ledgerService.getUserVirtualAccountsAsync(user.id);
      if (!existingVas.some((va) => va.currency.toUpperCase() === 'NGN')) {
        try {
          const activeProvider = this.paymentRegistry?.getActiveProviderId()?.toUpperCase();
          const va = await provisionVirtualAccountForExistingKyc({
            userId: user.id,
            email: user.email || undefined,
            phone: user.phoneNumber || undefined,
            fullName: verifiedName,
            activePaymentProvider: activeProvider,
          });
          await this.ledgerService.addVirtualAccount(user.id, {
            accountNumber: va.accountNumber,
            accountName: va.accountName,
            bankName: va.bankName,
            bankCode: va.bankCode,
            currency: 'NGN',
            provider: va.provider,
          });
        } catch (err) {
          console.warn(`[${params.provider} Webhook] Auto VA provisioning skipped for ${user.id}:`, err instanceof Error ? err.message : err);
        }
      }

      this.ledgerService.addNotification(
        user.id,
        'KYC Verified',
        `Your identity has been verified (${nextTier.replace('_', ' ')}). Higher limits are now active.`,
        'KYC',
        { tier: nextTier, provider: params.provider }
      );

      void this.ledgerService.getUserPushTokenAsync(user.id).then((token) => {
        if (token) return sendPushNotification(token, 'KYC_APPROVED', { tier: nextTier });
      }).catch(() => {});

      if (user.email) {
        void sendTransactionalEmail(
          user.email,
          'Your Kudi Identity Verification is Approved',
          `<p>Hello ${verifiedName},</p><p>Your Kudi identity verification has been approved (${nextTier.replace('_', ' ')}). Your dedicated account and limits are now active.</p>`
        ).catch(() => {});
      }
    } else {
      const rejectionReason = params.reason || `Verification rejected by ${params.provider}`;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          kycStatus: KYCStatus.REJECTED,
          kycRejectionReason: rejectionReason,
        },
      });
      await this.ledgerService.refreshUserCache(user.id);

      this.ledgerService.addNotification(
        user.id,
        'KYC Action Required',
        `Your identity verification could not be completed: ${rejectionReason}`,
        'KYC',
        { reason: rejectionReason, provider: params.provider }
      );

      void this.ledgerService.getUserPushTokenAsync(user.id).then((token) => {
        if (token) return sendPushNotification(token, 'KYC_REJECTED', { reason: rejectionReason });
      }).catch(() => {});

      if (user.email) {
        void sendTransactionalEmail(
          user.email,
          'Kudi Identity Verification Requires Attention',
          `<p>Hello ${user.fullName || 'there'},</p><p>We could not approve your identity verification: ${rejectionReason}. Please reopen the Kudi app to retry.</p>`
        ).catch(() => {});
      }
    }
  }

  // ─── MONNIFY WEBHOOK ───────────────────────────────────────────────────────

  public handleMonnifyWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const signature = request.headers['monnify-signature'] as string | undefined;
    const secretKey = (process.env.MONNIFY_WEBHOOK_SECRET || process.env.MONNIFY_SECRET_KEY || '').trim();

    if (!this.verifyHmacSignature(rawBody, signature, secretKey, 'sha512')) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Monnify Signature', 401));
    }

    const body = (request.body || {}) as any;
    const eventType = String(body.eventType || '').trim();
    const eventData = body.eventData || {};
    const reference =
      eventData.reference ||
      eventData.transactionReference ||
      eventData.paymentReference ||
      undefined;

    console.log(`[Monnify Webhook] Event=${eventType} Ref=${reference || 'n/a'}`);

    const accepted = await this.reserveWebhookEvent('monnify', reference, eventType, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Monnify webhook skipped');
    }

    if (eventType === 'SUCCESSFUL_TRANSACTION') {
      const destinationAccount = eventData.destinationAccountInformation?.accountNumber;
      const amountNGN = parseFloat(String(eventData.amountPaid || eventData.settlementAmount || '0'));

      let targetUserId: string | undefined;
      const accRef = eventData.accountReference || eventData.product?.reference;
      if (accRef && typeof accRef === 'string' && accRef.startsWith('KUDI_VA_')) {
        targetUserId = accRef.replace('KUDI_VA_', '');
      }

      if (!targetUserId && destinationAccount) {
        const va = await prisma.virtualAccount.findFirst({
          where: { accountNumber: destinationAccount },
          select: { userId: true },
        });
        if (va) targetUserId = va.userId;
      }

      if (targetUserId && Number.isFinite(amountNGN) && amountNGN > 0) {
        const rate = await this.getLiveNgnRate();
        const amountUSDC = Math.round((amountNGN / rate) * 1e6) / 1e6;

        const newBalanceUSDC = await this.ledgerService.creditUserBalance(
          targetUserId,
          amountUSDC,
          `MNF_WH_${reference || Date.now()}`,
          {
            type: 'NGN_VIRTUAL_ACCOUNT_DEPOSIT',
            provider: 'MONNIFY',
            accountNumber: destinationAccount,
            amountNGN,
            rateNGN: rate,
            payerName: eventData.paymentDescription || eventData.customer?.name
          }
        );

        if (this.io) {
          this.io.to(targetUserId).emit('deposit:received', {
            amountUSDC,
            amountNGN,
            newBalanceUSDC,
            provider: 'MONNIFY',
            reference: `MNF_WH_${reference}`
          });
        }
        console.log(`[Monnify Webhook] Credited user ${targetUserId} with ${amountUSDC.toFixed(2)} USDC`);
      }
    } else if (eventType === 'DISBURSEMENT_SUCCESSFUL' || eventType === 'SUCCESSFUL_DISBURSEMENT') {
      const payoutRef = eventData.reference || reference;
      if (payoutRef) {
        console.log(`[Monnify Webhook] Disbursement confirmed: ${payoutRef}`);
        await this.ledgerService.confirmSpendTransaction(payoutRef);
      }
    } else if (
      eventType === 'DISBURSEMENT_FAILED' ||
      eventType === 'FAILED_DISBURSEMENT' ||
      eventType === 'REVERSED_DISBURSEMENT'
    ) {
      const payoutRef = eventData.reference || reference;
      const reason = eventData.responseMessage || eventData.comment || 'Monnify disbursement rejected by banking network';
      if (payoutRef) {
        console.warn(`[Monnify Webhook] Disbursement failed for ${payoutRef}: ${reason}`);
        await this.ledgerService.reverseSpendTransaction(payoutRef, reason);
      }
    }

    return successResponse({ received: true }, 'Monnify webhook processed successfully');
  };

  // ─── SQUAD WEBHOOK ─────────────────────────────────────────────────────────

  public handleSquadWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const signature = (request.headers['x-squad-signature'] || request.headers['x-squad-encrypted-body']) as string | undefined;
    const secretKey = (process.env.SQUAD_SECRET_KEY || '').trim();

    const body = (request.body || {}) as any;
    const event = body.event || body.event_type || body.Event || (body.channel === 'virtual-account' ? 'virtual-account.credit' : undefined);
    const data = body.data || body.Body || body;

    if (!secretKey) {
      if (process.env.NODE_ENV === 'production') {
        console.error('SQUAD_SECRET_KEY not configured - rejecting Squad webhook in production');
        return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Squad webhook secret not configured', 401));
      }
      console.warn('[Webhook] SQUAD_SECRET_KEY not configured — development verification mode');
    } else {
      if (!signature) {
        return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Missing Squad HMAC Signature', 401));
      }
      const rawMatch = this.verifyHmacSignature(rawBody, signature, secretKey, 'sha512');
      let pipeMatch = false;
      if (!rawMatch && data.virtual_account_number) {
        const pipeString = `${data.transaction_reference || ''}|${data.virtual_account_number || ''}|${data.currency || 'NGN'}|${data.principal_amount || ''}|${data.settled_amount || ''}|${data.customer_identifier || ''}`;
        pipeMatch = this.verifyHmacSignature(pipeString, signature, secretKey, 'sha512');
      }
      if (!rawMatch && !pipeMatch) {
        return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Squad HMAC Signature', 401));
      }
    }

    const reference = data.transaction_reference || data.transaction_ref || data.reference || body.TransactionRef;
    console.log(`[Squad Webhook] Event=${event || 'unknown'} Ref=${reference || 'n/a'}`);

    const accepted = await this.reserveWebhookEvent('squad', reference, event, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Squad webhook skipped');
    }

    const isVirtualAccountDeposit =
      body.channel === 'virtual-account' ||
      data.channel === 'virtual-account' ||
      event === 'virtual_account.deposit' ||
      event === 'virtual-account.credit' ||
      event === 'charge.success' ||
      body.Event === 'charge_successful' ||
      data.transaction_indicator === 'C';

    if (isVirtualAccountDeposit) {
      const accountNumber = data.virtual_account_number || data.account_number;
      let amountNGN = 0;

      if (data.principal_amount) {
        amountNGN = parseFloat(String(data.principal_amount));
      } else if (data.settled_amount) {
        amountNGN = parseFloat(String(data.settled_amount));
      } else if (data.amount) {
        amountNGN = Number(data.amount) / 100;
      }

      let targetUserId: string | undefined;
      const custId = data.customer_identifier || body.customer_identifier;
      if (custId && typeof custId === 'string' && custId.startsWith('KUDI_VA_')) {
        targetUserId = custId.replace('KUDI_VA_', '');
      }

      if (!targetUserId && accountNumber) {
        const va = await prisma.virtualAccount.findFirst({
          where: { accountNumber },
          select: { userId: true }
        });
        if (va) targetUserId = va.userId;
      }

      if (targetUserId && Number.isFinite(amountNGN) && amountNGN > 0) {
        const rate = await this.getLiveNgnRate();
        const amountUSDC = Math.round((amountNGN / rate) * 1e6) / 1e6;

        const newBalanceUSDC = await this.ledgerService.creditUserBalance(
          targetUserId,
          amountUSDC,
          `SQUAD_WH_${reference || Date.now()}`,
          {
            type: 'NGN_VIRTUAL_ACCOUNT_DEPOSIT',
            provider: 'SQUAD',
            accountNumber,
            amountNGN,
            rateNGN: rate,
            senderRemarks: data.remarks || data.sender_name
          }
        );
        if (this.io) {
          this.io.to(targetUserId).emit('deposit:received', {
            amountUSDC,
            amountNGN,
            newBalanceUSDC,
            provider: 'SQUAD',
            reference: `SQUAD_WH_${reference}`
          });
        }
        console.log(`[Squad Webhook] Credited user ${targetUserId} with ${amountUSDC.toFixed(2)} USDC`);
      }
    } else if (event === 'transfer_successful' || event === 'payout.success') {
      if (reference) {
        console.log(`[Squad Webhook] Outbound transfer confirmed: ${reference}`);
        await this.ledgerService.confirmSpendTransaction(reference);
      }
    } else if (event === 'transfer_failed' || event === 'payout.failed') {
      if (reference) {
        const reason = data.message || data.remark || 'Squad transfer rejected by banking network';
        console.warn(`[Squad Webhook] Outbound transfer failed for ${reference}: ${reason}`);
        await this.ledgerService.reverseSpendTransaction(reference, reason);
      }
    }

    return successResponse({ received: true }, 'Squad webhook processed successfully');
  };

  // ─── BACHS WEBHOOK ─────────────────────────────────────────────────────────

  public handleBachsWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const signingSecret = (process.env.BACHS_WEBHOOK_SIGNING_SECRET || '').trim();

    if (!this.verifyBachsSignature(request, rawBody, signingSecret)) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Bachs Signature', 401));
    }

    const body = (request.body || {}) as any;
    const event = String(body.type || '').trim();
    const data = body.data || {};
    const eventId = body.id || data.reference || data.id;

    console.log(`[Bachs Webhook] Event=${event} Ref=${eventId || 'n/a'}`);

    const accepted = await this.reserveWebhookEvent('bachs', eventId, event, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Bachs webhook skipped');
    }

    if (event === 'collection.succeeded') {
      const reference = data.id;
      const amountNGN = data.amount ? String(data.amount) : '0.00';
      const settlementAmount = data.settlement_amount || '0.00';
      const settlementCurrency = data.settlement_currency || 'NGN';
      const processingFee = data.processing_fee || '0.00';
      const feeBearer = data.fee_bearer || 'merchant';

      const senderName = data.payment_method_details?.bank_transfer?.sender_name;
      const senderBank = data.payment_method_details?.bank_transfer?.sender_bank;
      const virtualAccount = data.payment_method_details?.bank_transfer?.virtual_account;
      const vaAccountNumber = virtualAccount?.account_number;
      const vaId = virtualAccount?.id;

      let targetUserId: string | undefined;
      if (vaAccountNumber) {
        const va = await prisma.virtualAccount.findFirst({
          where: { accountNumber: vaAccountNumber },
          select: { userId: true }
        });
        if (va) targetUserId = va.userId;
      }

      let amountToCredit = parseFloat(amountNGN);
      if (processingFee && feeBearer === 'merchant') {
        const parsedSettlement = parseFloat(settlementAmount);
        if (Number.isFinite(parsedSettlement) && parsedSettlement > 0) {
          amountToCredit = parsedSettlement;
        }
      }

      if (targetUserId && Number.isFinite(amountToCredit) && amountToCredit > 0) {
        const rate = await this.getLiveNgnRate();
        const amountUSDC = Math.round((amountToCredit / rate) * 1e6) / 1e6;

        const newBalanceUSDC = await this.ledgerService.creditUserBalance(
          targetUserId,
          amountUSDC,
          `BACHS_WH_${reference || Date.now()}`,
          {
            type: 'NGN_VIRTUAL_ACCOUNT_DEPOSIT',
            provider: 'BACHS',
            accountNumber: vaAccountNumber,
            amountNGN: parseFloat(amountNGN),
            rateNGN: rate,
            senderRemarks: senderName ? `${senderName}${senderBank ? ` from ${senderBank}` : ''}` : undefined,
            metadata: {
              settlementAmount,
              settlementCurrency,
              processingFee,
              feeBearer,
              vaId
            }
          }
        );
        if (this.io) {
          this.io.to(targetUserId).emit('deposit:received', {
            amountUSDC,
            amountNGN: parseFloat(amountNGN),
            newBalanceUSDC,
            provider: 'BACHS',
            reference: `BACHS_WH_${reference}`
          });
        }
        console.log(`[Bachs Webhook] Credited user ${targetUserId} with ${amountUSDC.toFixed(2)} USDC`);
      }
    } else if (event === 'payout.created') {
      console.log(`[Bachs Webhook] Payout created: ${data.reference || data.id} (status: ${data.status})`);
    } else if (event === 'payout.paid') {
      const payoutRef = data.reference || data.id;
      if (payoutRef) {
        console.log(`[Bachs Webhook] Payout paid: ${payoutRef}`);
        await this.ledgerService.confirmSpendTransaction(payoutRef);
      }
    } else if (event === 'payout.failed') {
      const payoutRef = data.reference || data.id;
      const reason = data.failure_reason || 'Bachs payout could not be delivered';
      if (payoutRef) {
        console.warn(`[Bachs Webhook] Payout failed for ${payoutRef}: ${reason}`);
        await this.ledgerService.reverseSpendTransaction(payoutRef, reason);
      }
    } else if (event === 'capability.updated') {
      const status = String(data.status || '').toLowerCase();
      const accountId = data.account_id || data.account || body.account;
      console.log(`[Bachs Webhook] Capability updated: account=${accountId || 'unknown'} status=${status}`);

      if (accountId && (status === 'active' || status === 'enabled' || status === 'approved')) {
        try {
          const pendingKey = `bachs_pending_va:${accountId}`;
          const row = await prisma.appConfig.findUnique({ where: { key: pendingKey } });
          if (row?.value) {
            const parsed = JSON.parse(row.value) as { userId?: string; fullName?: string; email?: string };
            if (parsed.userId) {
              const existingVas = await this.ledgerService.getUserVirtualAccountsAsync(parsed.userId);
              if (!existingVas.some((va) => va.currency.toUpperCase() === 'NGN' && va.provider.toUpperCase() === 'BACHS')) {
                const va = await provisionVirtualAccountForExistingKyc({
                  userId: parsed.userId,
                  fullName: parsed.fullName,
                  email: parsed.email,
                  activePaymentProvider: 'BACHS',
                });
                await this.ledgerService.addVirtualAccount(parsed.userId, {
                  accountNumber: va.accountNumber,
                  accountName: va.accountName,
                  bankName: va.bankName,
                  bankCode: va.bankCode,
                  currency: 'NGN',
                  provider: 'BACHS',
                });
                this.io?.to(parsed.userId).emit('virtual_account:ready', {
                  currency: 'NGN',
                  account: va,
                });
              }
              await prisma.appConfig.delete({ where: { key: pendingKey } }).catch(() => {});
            }
          }
        } catch (err) {
          console.warn('[Bachs Webhook] Pending VA auto-provisioning error:', err instanceof Error ? err.message : err);
        }
      }
    }

    return successResponse({ received: true }, 'Bachs webhook processed successfully');
  };

  // ─── KORAPAY (DEPRECATED) ──────────────────────────────────────────────────

  public handleKorapayWebhook = async (_request: FastifyRequest, reply: FastifyReply) => {
    return reply
      .status(410)
      .send(errorResponse('PROVIDER_DEPRECATED', 'Korapay webhook endpoint has been deprecated.', 410));
  };

  // ─── GLOBAL FIAT WEBHOOKS (BRIDGE / BVNK / CLEAR JUNCTION) ─────────────────

  public handleBridgeWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const sig = (request.headers['x-webhook-signature'] || request.headers['bridge-signature']) as string | undefined;
    const secret = (process.env.BRIDGE_WEBHOOK_SECRET || process.env.BRIDGE_API_KEY || '').trim();

    if (!this.verifyHmacSignature(rawBody, sig, secret, 'sha256')) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Bridge webhook signature', 401));
    }

    const body = (request.body || {}) as any;
    const eventType = String(body.event_type || body.type || '').trim().toLowerCase();
    const data = body.event_object || body.data || body;
    const eventId = body.event_id || body.id || data.id || data.client_reference_id;

    console.log(`[Bridge Webhook] Event=${eventType} Ref=${eventId || 'n/a'}`);

    const accepted = await this.reserveWebhookEvent('bridge', eventId, eventType, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Bridge webhook skipped');
    }

    if (eventType.includes('virtual_account.activity') || eventType.includes('deposit') || data.type === 'funds_received') {
      const amount = Number(data.amount ?? data.receipt?.initial_amount ?? 0);
      const currency = String(data.currency || data.source?.currency || 'USD').toUpperCase();
      await this.creditGlobalVirtualAccountDeposit({
        provider: 'BRIDGE',
        reference: String(data.id || eventId || Date.now()),
        currency,
        amount,
        accountNumber: data.destination_account_number || data.account_number,
        iban: data.iban,
        externalAccountId: data.virtual_account_id || data.customer_id,
      });
    } else if (eventType.includes('transfer') || eventType.includes('payout')) {
      const payoutRef = data.client_reference_id || data.reference || data.id;
      const state = String(data.state || data.status || '').toLowerCase();
      if (payoutRef) {
        if (['payment_processed', 'completed', 'paid', 'success'].includes(state)) {
          await this.ledgerService.confirmSpendTransaction(payoutRef);
        } else if (['failed', 'returned', 'refunded', 'cancelled', 'canceled'].includes(state)) {
          await this.ledgerService.reverseSpendTransaction(payoutRef, data.failure_reason || 'Bridge payout failed');
        }
      }
    }

    return successResponse({ received: true }, 'Bridge webhook processed');
  };

  public handleBvnkWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const sig = (request.headers['x-bvnk-signature'] || request.headers['x-signature']) as string | undefined;
    const secret = (process.env.BVNK_WEBHOOK_SECRET || process.env.BVNK_API_SECRET || '').trim();

    if (!this.verifyHmacSignature(rawBody, sig, secret, 'sha256')) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid BVNK webhook signature', 401));
    }

    const body = (request.body || {}) as any;
    const eventType = String(body.type || body.event || body.status || '').trim().toLowerCase();
    const data = body.data || body;
    const eventId = body.uuid || body.id || data.reference || data.uuid;

    console.log(`[BVNK Webhook] Event=${eventType} Ref=${eventId || 'n/a'}`);

    const accepted = await this.reserveWebhookEvent('bvnk', eventId, eventType, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate BVNK webhook skipped');
    }

    const direction = String(data.direction || body.direction || '').toUpperCase();
    const status = String(data.status || body.status || '').toUpperCase();
    if (direction === 'IN' || eventType.includes('deposit') || eventType.includes('credit')) {
      if (['COMPLETE', 'COMPLETED', 'SETTLED', 'PAID', 'SUCCESS'].includes(status) || eventType.includes('completed')) {
        const amount = Number(data.paidAmount ?? data.amount ?? 0);
        const currency = String(data.paidCurrency || data.currency || 'USD').toUpperCase();
        await this.creditGlobalVirtualAccountDeposit({
          provider: 'BVNK',
          reference: String(data.reference || data.uuid || eventId || Date.now()),
          currency,
          amount,
          accountNumber: data.accountNumber,
          iban: data.iban,
          externalAccountId: data.walletId || data.accountId,
        });
      }
    } else {
      const payoutRef = data.reference || data.externalReference || data.uuid;
      if (payoutRef) {
        if (['COMPLETE', 'COMPLETED', 'SETTLED', 'PAID', 'SUCCESS'].includes(status)) {
          await this.ledgerService.confirmSpendTransaction(payoutRef);
        } else if (['FAILED', 'REJECTED', 'CANCELLED', 'EXPIRED'].includes(status)) {
          await this.ledgerService.reverseSpendTransaction(payoutRef, data.reason || 'BVNK payout failed');
        }
      }
    }

    return successResponse({ received: true }, 'BVNK webhook processed');
  };

  public handleClearJunctionWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const sig = (request.headers['x-cj-signature'] || request.headers['x-signature']) as string | undefined;
    const secret = (process.env.CLEAR_JUNCTION_WEBHOOK_SECRET || process.env.CLEAR_JUNCTION_API_PASSWORD || '').trim();

    if (!this.verifyHmacSignature(rawBody, sig, secret, 'sha512')) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Clear Junction webhook signature', 401));
    }

    const body = (request.body || {}) as any;
    const eventType = String(body.type || body.operType || body.status || '').trim().toLowerCase();
    const eventId = body.orderReference || body.clientOrder || body.operTimestamp || undefined;

    console.log(`[ClearJunction Webhook] Event=${eventType} Ref=${eventId || 'n/a'}`);

    const accepted = await this.reserveWebhookEvent('clear_junction', eventId, eventType, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Clear Junction webhook skipped');
    }

    const status = String(body.status || '').toLowerCase();
    const isPayin = eventType.includes('payin') || eventType.includes('credit') || eventType.includes('inbound');

    if (isPayin && ['settled', 'captured', 'completed', 'success'].includes(status)) {
      const amount = Number(body.amount ?? 0);
      const currency = String(body.currency || 'EUR').toUpperCase();
      await this.creditGlobalVirtualAccountDeposit({
        provider: 'CLEAR_JUNCTION',
        reference: String(body.orderReference || body.clientOrder || Date.now()),
        currency,
        amount,
        accountNumber: body.paymentDetails?.payeeRequisite?.accountNumber,
        iban: body.paymentDetails?.payeeRequisite?.iban || body.iban,
        externalAccountId: body.walletUuid,
      });
    } else {
      const payoutRef = body.clientOrder || body.orderReference;
      if (payoutRef) {
        if (['settled', 'captured', 'completed', 'paid', 'success'].includes(status)) {
          await this.ledgerService.confirmSpendTransaction(payoutRef);
        } else if (['declined', 'failed', 'rejected', 'canceled', 'cancelled', 'returned'].includes(status)) {
          await this.ledgerService.reverseSpendTransaction(
            payoutRef,
            body.subStatuses?.[0]?.message || 'Clear Junction payout rejected'
          );
        }
      }
    }

    return successResponse({ received: true }, 'Clear Junction webhook processed');
  };

  // ─── KYC WEBHOOKS (DOJAH / SUMSUB) ─────────────────────────────────────────

  public handleDojahWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const sig = (request.headers['x-dojah-signature'] || request.headers['x-signature']) as string | undefined;
    const secret = (process.env.DOJAH_WEBHOOK_SECRET || process.env.DOJAH_API_KEY || '').trim();

    if (!this.verifyHmacSignature(rawBody, sig, secret, 'sha256')) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Dojah webhook signature', 401));
    }

    const body = (request.body || {}) as any;
    const referenceId = String(body.reference_id || body.data?.reference_id || '').trim();
    const verificationStatus = String(body.verification_status || body.status || '').toLowerCase();

    console.log(`[Dojah Webhook] Status=${verificationStatus} Ref=${referenceId || 'n/a'}`);

    const accepted = await this.reserveWebhookEvent('dojah', referenceId || undefined, verificationStatus, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Dojah webhook skipped');
    }

    // Extract userId from Dojah reference_id (`kyc_<userId>_<ts>`)
    let userId: string | undefined;
    if (referenceId.startsWith('kyc_')) {
      const parts = referenceId.split('_');
      if (parts.length >= 3) {
        userId = parts.slice(1, -1).join('_');
      }
    }
    if (!userId && typeof body.user_id === 'string') {
      userId = body.user_id.trim();
    }

    if (userId) {
      const approved =
        verificationStatus === 'completed' && (body.status === true || body.status === 'true');
      const rejected =
        verificationStatus === 'failed' ||
        (verificationStatus === 'completed' && body.status === false);

      const fullName =
        body.full_name ||
        `${body.first_name ?? ''} ${body.last_name ?? ''}`.trim() ||
        undefined;

      if (approved) {
        await this.handleKycWebhookOutcome({
          userId,
          provider: 'DOJAH',
          approved: true,
          tier: KYCTier.TIER_2,
          fullName,
        });
      } else if (rejected) {
        await this.handleKycWebhookOutcome({
          userId,
          provider: 'DOJAH',
          approved: false,
          reason: body.message || 'Dojah identity verification failed',
        });
      }
    }

    return successResponse({ received: true }, 'Dojah webhook processed');
  };

  public handleSumsubWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const sig = request.headers['x-payload-digest'] as string | undefined;
    const algHeader = String(request.headers['x-payload-digest-alg'] || 'HMAC_SHA256_HEX').toUpperCase();
    const algo: 'sha256' | 'sha512' | 'sha1' = algHeader.includes('512')
      ? 'sha512'
      : algHeader.includes('SHA1')
        ? 'sha1'
        : 'sha256';
    const secret = (process.env.SUMSUB_WEBHOOK_SECRET || process.env.SUMSUB_APP_SECRET || '').trim();

    if (!this.verifyHmacSignature(rawBody, sig, secret, algo)) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Sumsub webhook signature', 401));
    }

    const body = (request.body || {}) as any;
    const eventType = String(body.type || '').trim();
    const externalUserId = typeof body.externalUserId === 'string' ? body.externalUserId.trim() : '';
    const reviewStatus = String(body.reviewStatus || '').toLowerCase();
    const reviewAnswer = String(body.reviewResult?.reviewAnswer || '').toUpperCase();
    const eventId = body.correlationId || `${body.applicantId || externalUserId}:${reviewStatus}:${reviewAnswer}`;

    console.log(`[Sumsub Webhook] Type=${eventType} Review=${reviewStatus}/${reviewAnswer}`);

    const accepted = await this.reserveWebhookEvent('sumsub', eventId, eventType, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Sumsub webhook skipped');
    }

    if (externalUserId && (eventType === 'applicantReviewed' || reviewStatus === 'completed')) {
      if (reviewAnswer === 'GREEN') {
        await this.handleKycWebhookOutcome({
          userId: externalUserId,
          provider: 'SUMSUB',
          approved: true,
          tier: KYCTier.TIER_2,
        });
      } else if (reviewAnswer === 'RED') {
        const labels = Array.isArray(body.reviewResult?.rejectLabels)
          ? body.reviewResult.rejectLabels.join(', ')
          : '';
        const reason =
          body.reviewResult?.moderationComment ||
          body.reviewResult?.clientComment ||
          (labels ? `Rejected: ${labels}` : 'Identity rejected by Sumsub');
        await this.handleKycWebhookOutcome({
          userId: externalUserId,
          provider: 'SUMSUB',
          approved: false,
          reason,
        });
      }
    }

    return successResponse({ received: true }, 'Sumsub webhook processed');
  };

  // ─── PRIVY WEBHOOK ─────────────────────────────────────────────────────────

  private verifyPrivySvixSignature(request: FastifyRequest, rawBody: string, secret: string): boolean {
    if (!secret) {
      if (process.env.NODE_ENV === 'production') {
        console.error('PRIVY_WEBHOOK_SIGNING_SECRET not configured - rejecting Privy webhook in production');
        return false;
      }
      console.warn('[Webhook] PRIVY_WEBHOOK_SIGNING_SECRET not configured — development verification mode');
      return true;
    }

    const svixId = request.headers['svix-id'] as string | undefined;
    const svixTimestamp = request.headers['svix-timestamp'] as string | undefined;
    const svixSignature = request.headers['svix-signature'] as string | undefined;
    if (!svixId || !svixTimestamp || !svixSignature || !rawBody) {
      return false;
    }

    const ts = parseInt(svixTimestamp, 10);
    if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > 300) {
      return false;
    }

    const keyBase64 = secret.startsWith('whsec_') ? secret.slice(6) : secret;
    const keyBytes = Buffer.from(keyBase64, 'base64');
    const expectedSig = crypto
      .createHmac('sha256', keyBytes)
      .update(`${svixId}.${svixTimestamp}.${rawBody}`, 'utf8')
      .digest('base64');

    const candidates = svixSignature
      .split(' ')
      .map((part) => part.trim())
      .filter((part) => part.startsWith('v1,'))
      .map((part) => part.slice(3));

    return candidates.some((candidate) => this.timingSafeEquals(expectedSig, candidate));
  }

  public handlePrivyWebhook = async (request: FastifyRequest, reply: FastifyReply) => {
    const rawBody = this.getRawBody(request);
    const signingSecret = process.env.PRIVY_WEBHOOK_SIGNING_SECRET?.trim() || '';

    if (!this.verifyPrivySvixSignature(request, rawBody, signingSecret)) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED_WEBHOOK', 'Invalid Privy webhook signature', 401));
    }

    const body = (request.body || {}) as any;
    const eventType = typeof body.type === 'string' ? body.type : undefined;
    const user = body.user && typeof body.user === 'object' ? body.user : {};
    const privyUserId = typeof user.id === 'string' ? user.id.trim() : '';
    const emailAddress = typeof user.email?.address === 'string' ? user.email.address.trim().toLowerCase() : undefined;
    const phoneNumber = typeof user.phone?.number === 'string' ? user.phone.number.trim() : undefined;

    console.log(`[Privy Webhook] Event=${eventType || 'unknown'} PrivyUser=${privyUserId || 'n/a'}`);

    const eventId = typeof body.id === 'string' ? body.id : privyUserId || undefined;
    const accepted = await this.reserveWebhookEvent('privy', eventId, eventType, body, rawBody);
    if (!accepted) {
      return successResponse({ received: true, duplicate: true }, 'Duplicate Privy webhook skipped');
    }

    if (eventType === 'user.created' && privyUserId) {
      const existing = await this.ledgerService.findOrFetchUserByIdentifier(privyUserId, emailAddress, phoneNumber);
      if (!existing) {
        this.ledgerService.registerUser(privyUserId, phoneNumber, emailAddress, privyUserId);
      }
    }

    return successResponse({ received: true }, 'Privy webhook processed successfully');
  };
}
