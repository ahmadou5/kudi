import crypto from 'node:crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { KYCStatus, KYCTier } from '@kudi/types';
import { PaymentProviderRegistry } from '@kudi/payment-providers';
import { prisma } from '@kudi/database';
import { apiRoutes } from '@kudi/api-contracts';
import { apiConfig } from '@kudi/config';
import { LedgerService } from '../../services/ledgerService';
import { successResponse, errorResponse } from '../../utils/response';
import {
  verifyIdentityOnly,
  provisionVirtualAccountForExistingKyc,
  getIdentityProviderStatus,
  isSimulatedAllowed,
  VaProvisioningError,
  type ProvisionedVirtualAccount
} from '../../lib/identityVerification';
import { isSumsubConfigured, ensureApplicant } from '../../lib/sumsub';
import { BachsCapabilityPendingError } from '../../lib/bachs';
import {
  buildDojahWidgetUrl,
  createSumsubWebSdkSession,
  isDojahWidgetConfigured,
  loadKycSession,
  saveKycSession,
  clearKycSession,
  lookupDojahSession,
  lookupSumsubSession,
  sumsubWebSdkHtml,
  KYC_SESSION_TTL_MS,
  type KycSessionProviderName,
  type SessionCheckState
} from '../../lib/kycSession';
import { sendPushNotification } from '../../lib/notifications';
import { getAuthenticatedUser } from '../../utils/authGuards';

function splitName(fullName?: string | null) {
  const parts = (fullName ?? '').trim().split(/\s+/).filter(Boolean);
  const [firstName = '', ...rest] = parts;
  return { firstName, lastName: rest.join(' ') };
}

function requestOrigin(request: FastifyRequest): string {
  const configured = (process.env.PUBLIC_API_URL || '').replace(/\/$/, '');
  if (configured) return configured;
  const host = request.headers.host;
  if (host) return `${request.protocol}://${host}`;
  return `http://localhost:${process.env.PORT || 4000}`;
}

export function hashIdentityNumber(idType: 'BVN' | 'NIN', idNumber: string): string {
  const secret = (process.env.KYC_HASH_SALT || process.env.JWT_SECRET || '').trim();
  const payload = `${idType}:${String(idNumber).trim()}`;
  if (secret) {
    return crypto.createHmac('sha256', secret).update(payload).digest('hex');
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('KYC_HASH_SALT or JWT_SECRET must be configured in production');
  }
  return crypto.createHash('sha256').update(payload).digest('hex');
}

export class KYCController {
  constructor(
    private ledgerService: LedgerService,
    private paymentRegistry?: PaymentProviderRegistry
  ) {}

  private getActiveNgnProviderName(): string {
    return (
      this.paymentRegistry?.getActiveProviderId()?.toUpperCase() ||
      apiConfig.ACTIVE_PAYMENT_PROVIDER ||
      'BACHS'
    );
  }

  public verifyID = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const body = (request.body || {}) as {
      userId?: string;
      idNumber?: string;
      idType?: string;
      firstName?: string;
      lastName?: string;
      dob?: string;
      email?: string;
      phone?: string;
      address?: string;
    };

    const userId = authUser?.userId;
    const cleanIdNumber = String(body.idNumber || '').trim();
    const normalizedIdType = String(body.idType || '').trim().toUpperCase();

    if (!userId || !cleanIdNumber) {
      return reply.status(400).send(errorResponse('MISSING_FIELDS', 'Authenticated user and idNumber are required', 400));
    }

    if (normalizedIdType !== 'BVN' && normalizedIdType !== 'NIN') {
      return reply.status(400).send(errorResponse('INVALID_ID_TYPE', 'idType must be either "BVN" or "NIN"', 400));
    }
    const idType: 'BVN' | 'NIN' = normalizedIdType;

    if (!/^\d{11}$/.test(cleanIdNumber)) {
      return reply.status(400).send(errorResponse('INVALID_ID_FORMAT', `Invalid ${idType} format. ${idType} must be 11 digits.`, 400));
    }

    // Check duplicate BVN/NIN across other verified user accounts
    const idHash = hashIdentityNumber(idType, cleanIdNumber);
    const duplicateUser = await prisma.user.findFirst({
      where: {
        id: { not: userId },
        status: { not: 'DELETED' },
        kycStatus: KYCStatus.VERIFIED,
        ...(idType === 'BVN' ? { kycBvnHash: idHash } : { kycNinHash: idHash }),
      },
      select: { id: true },
    });

    if (duplicateUser) {
      return reply.status(409).send(
        errorResponse(
          'DUPLICATE_IDENTITY',
          `This ${idType} is already verified on another Kudi account.`,
          409
        )
      );
    }

    const existingUser = await this.ledgerService.getUserAsync(userId);

    try {
      // Honor admin-configured identity_provider (never force Dojah over Sumsub)
      const verification = await verifyIdentityOnly({
        userId,
        email: body.email || existingUser?.email,
        checkType: idType,
        idNumber: cleanIdNumber,
        firstName: body.firstName,
        lastName: body.lastName,
        dob: body.dob,
      });

      if (!verification.verified) {
        const rejectionReason = verification.message || 'Identity verification failed';
        await prisma.user.update({
          where: { id: userId },
          data: {
            kycStatus: KYCStatus.REJECTED,
            kycRejectionReason: rejectionReason,
          },
        }).catch(() => {});
        this.ledgerService.updateUserKYC(
          userId,
          KYCStatus.REJECTED,
          existingUser?.kycTier || KYCTier.UNVERIFIED,
          idType,
          rejectionReason
        );

        void this.ledgerService.getUserPushTokenAsync(userId).then((token) => {
          if (token) {
            return sendPushNotification(token, 'KYC_REJECTED', { reason: rejectionReason });
          }
        }).catch(() => {});

        return reply.status(400).send(
          errorResponse('KYC_VERIFICATION_FAILED', rejectionReason, 400)
        );
      }

      // Persist verified KYC status, hash, and verified legal name BEFORE VA provisioning
      // so a VaProvisioningError leaves the user verified and eligible for retryVirtualAccount.
      const assignedTier =
        existingUser?.kycTier === KYCTier.TIER_2 ? KYCTier.TIER_2 : KYCTier.TIER_1;
      const verifiedName = (verification.name || `${body.firstName ?? ''} ${body.lastName ?? ''}`).trim() || existingUser?.fullName || 'Kudi User';
      const verifiedParts = splitName(verifiedName);

      await prisma.user.update({
        where: { id: userId },
        data: {
          kycStatus: KYCStatus.VERIFIED,
          kycTier: assignedTier,
          kycMethod: idType,
          kycRejectionReason: null,
          fullName: verifiedName,
          ...(idType === 'BVN' ? { kycBvnHash: idHash } : { kycNinHash: idHash }),
        },
      });

      this.ledgerService.updateUserKYC(userId, KYCStatus.VERIFIED, assignedTier, idType, null);
      this.ledgerService.updateUserProfile(userId, {
        fullName: verifiedName,
        ...(verifiedParts.firstName ? { firstName: verifiedParts.firstName } : {}),
        ...(verifiedParts.lastName ? { lastName: verifiedParts.lastName } : {}),
        ...(verification.dob ? { dob: verification.dob } : {}),
        profileCompleted: true,
      });

      // Provision NGN Virtual Account using active payment rail (MONNIFY | SQUAD | BACHS)
      let virtualAccount: ProvisionedVirtualAccount | null = null;
      let vaPending = false;
      let vaMessage: string | undefined;

      const activeProvider = this.getActiveNgnProviderName();
      const existingAccounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);
      const existingActiveVa = existingAccounts.find(
        (a) => a.currency.toUpperCase() === 'NGN' && a.provider.toUpperCase() === activeProvider
      );

      if (existingActiveVa) {
        virtualAccount = {
          accountNumber: existingActiveVa.accountNumber,
          accountName: existingActiveVa.accountName,
          bankName: existingActiveVa.bankName,
          bankCode: existingActiveVa.bankCode,
          provider: existingActiveVa.provider.toUpperCase() as 'MONNIFY' | 'SQUAD' | 'BACHS',
        };
      } else {
        try {
          virtualAccount = await provisionVirtualAccountForExistingKyc({
            userId,
            email: body.email || existingUser?.email,
            phone: body.phone || existingUser?.phoneNumber,
            address: body.address,
            checkType: idType,
            idNumber: cleanIdNumber,
            fullName: verifiedName,
            firstName: verifiedParts.firstName || body.firstName,
            lastName: verifiedParts.lastName || body.lastName,
            dob: verification.dob || body.dob,
            activePaymentProvider: activeProvider,
          });
        } catch (vaErr) {
          if (vaErr instanceof BachsCapabilityPendingError) {
            vaPending = true;
            vaMessage = vaErr.message;
          } else {
            throw vaErr;
          }
        }

        if (virtualAccount) {
          // Fail loudly if DB persistence fails — never return 200 with an unpersisted account number
          try {
            await this.ledgerService.addVirtualAccount(userId, {
              accountNumber: virtualAccount.accountNumber,
              accountName: virtualAccount.accountName,
              bankName: virtualAccount.bankName,
              bankCode: virtualAccount.bankCode,
              currency: 'NGN',
              provider: virtualAccount.provider,
            });
          } catch (persistErr) {
            const persistMessage = persistErr instanceof Error ? persistErr.message : String(persistErr);
            console.error('[KYC] Virtual account provisioned but failed to persist to DB:', persistMessage);
            return reply.status(502).send(
              errorResponse(
                'VA_PERSISTENCE_FAILED',
                'Identity verified, but saving your virtual account failed. Please tap retry to restore your virtual account.',
                502
              )
            );
          }
        }
      }

      void this.ledgerService.getUserPushTokenAsync(userId).then((token) => {
        if (token) {
          return sendPushNotification(token, 'KYC_APPROVED', { tier: assignedTier });
        }
      }).catch(() => {});

      return successResponse({
        verified: true,
        tier: assignedTier,
        name: verifiedName,
        dob: verification.dob,
        photo: verification.photo,
        provider: verification.provider,
        vaPending,
        message:
          vaMessage ??
          (vaPending
            ? 'Identity verified! Your Naira virtual account is activating and will appear shortly.'
            : 'KYC Approved & Virtual Account Active'),
        virtualAccount,
      });
    } catch (err) {
      if (err instanceof VaProvisioningError) {
        return reply.status(502).send(
          errorResponse(
            'VA_PROVISIONING_FAILED',
            `Identity verified, but virtual account provisioning failed (${err.message}). Please retry virtual account setup.`,
            502
          )
        );
      }
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(500).send(errorResponse('KYC_ERROR', message, 500));
    }
  };

  public retryVirtualAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { userId } = request.params as { userId: string };
    const body = (request.body || {}) as { dob?: string; address?: string; phone?: string };

    if (!authUser || authUser.userId !== userId) {
      return reply.status(403).send(errorResponse('FORBIDDEN', 'You can only access your own account', 403));
    }

    let user;
    try {
      user = await prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, email: true, phoneNumber: true, fullName: true, kycStatus: true }
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(500).send(errorResponse('DB_ERROR', message, 500));
    }

    if (!user || user.kycStatus !== KYCStatus.VERIFIED) {
      return reply
        .status(409)
        .send(errorResponse('KYC_REQUIRED', 'Complete identity verification before provisioning a virtual account', 409));
    }

    // Prevent unlimited duplicate NGN virtual accounts for the same active provider
    const activeProvider = this.getActiveNgnProviderName();
    const existingAccounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);
    const existingForProvider = existingAccounts.find(
      (a) => a.currency.toUpperCase() === 'NGN' && a.provider.toUpperCase() === activeProvider
    );
    if (existingForProvider) {
      return successResponse({
        accounts: existingAccounts,
        virtualAccount: existingForProvider,
        alreadyExisted: true,
      });
    }

    try {
      const parsedName = splitName(user.fullName);
      const virtualAccount = await provisionVirtualAccountForExistingKyc({
        userId,
        email: user.email || undefined,
        phone: body.phone || user.phoneNumber || undefined,
        address: body.address,
        dob: body.dob,
        fullName: user.fullName || undefined,
        firstName: parsedName.firstName || undefined,
        lastName: parsedName.lastName || undefined,
        activePaymentProvider: activeProvider,
      });

      await this.ledgerService.addVirtualAccount(userId, {
        accountNumber: virtualAccount.accountNumber,
        accountName: virtualAccount.accountName,
        bankName: virtualAccount.bankName,
        bankCode: virtualAccount.bankCode,
        currency: 'NGN',
        provider: virtualAccount.provider
      });

      const accounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);
      return successResponse({ accounts, virtualAccount });
    } catch (err) {
      if (err instanceof BachsCapabilityPendingError) {
        const accounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);
        return successResponse({ accounts, virtualAccount: null, pending: true }, err.message);
      }
      if (err instanceof VaProvisioningError) {
        return reply.status(502).send(errorResponse('VA_PROVISIONING_FAILED', err.message, 502));
      }
      const message = err instanceof Error ? err.message : String(err);
      return reply.status(500).send(errorResponse('VA_PROVISIONING_ERROR', message, 500));
    }
  };

  public createKycSession = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication required', 401));
    }

    const body = (request.body ?? {}) as {
      firstName?: string;
      lastName?: string;
      email?: string;
      phone?: string;
    };

    try {
      const status = await getIdentityProviderStatus();
      let provider: KycSessionProviderName | null = status.effective;

      if (!provider) {
        if (!isSimulatedAllowed()) {
          return reply
            .status(503)
            .send(
              errorResponse(
                'KYC_PROVIDER_UNAVAILABLE',
                'No identity verification provider is configured. Add Dojah or Sumsub credentials in Settings.',
                503
              )
            );
        }
        provider = 'SIMULATED';
      }

      if (provider === 'DOJAH' && !isDojahWidgetConfigured()) {
        if (status.configured.SUMSUB && isSumsubConfigured()) {
          console.warn('[KYC] DOJAH_WIDGET_ID not set — falling back to SUMSUB hosted flow');
          provider = 'SUMSUB';
        } else {
          return reply
            .status(503)
            .send(
              errorResponse(
                'KYC_PROVIDER_MISCONFIGURED',
                'Dojah widget is not configured. Publish a flow in EasyOnboard and set DOJAH_WIDGET_ID, or switch provider in admin Settings.',
                503
              )
            );
        }
      }

      const user = await prisma.user.findUnique({
        where: { id: userId },
        select: { fullName: true, email: true, phoneNumber: true, kycStatus: true, kycTier: true }
      });
      const parsedName = splitName(user?.fullName);
      const firstName = body.firstName?.trim() || parsedName.firstName || undefined;
      const lastName = body.lastName?.trim() || parsedName.lastName || undefined;
      const email = body.email?.trim() || user?.email || undefined;

      let url: string | null = null;
      const record: { provider: KycSessionProviderName; referenceId?: string; applicantId?: string; createdAt: number } = {
        provider,
        createdAt: Date.now()
      };

      if (provider === 'DOJAH') {
        record.referenceId = `kyc_${userId}_${Date.now().toString(36)}`;
        url = buildDojahWidgetUrl({ referenceId: record.referenceId, firstName, lastName, email });
      } else if (provider === 'SUMSUB') {
        const applicant = await ensureApplicant({ userId, email, firstName, lastName });
        record.applicantId = applicant.id;
        url = `${requestOrigin(request)}${apiRoutes.kyc.websdk}?lang=en`;
      }

      await saveKycSession(userId, record);

      // Persist KYCStatus.PENDING when hosted session starts (preserve VERIFIED if upgrading Tier 1 -> Tier 2)
      if (user && user.kycStatus !== KYCStatus.VERIFIED) {
        await prisma.user.update({
          where: { id: userId },
          data: { kycStatus: KYCStatus.PENDING, kycRejectionReason: null },
        }).catch(() => {});
        this.ledgerService.updateUserKYC(
          userId,
          KYCStatus.PENDING,
          (user.kycTier as KYCTier) || KYCTier.UNVERIFIED,
          provider,
          null
        );
      }

      return successResponse({
        provider,
        url,
        expiresAt: new Date(Date.now() + KYC_SESSION_TTL_MS).toISOString()
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[KYC] Failed to create verification session:', message);
      return reply.status(500).send(errorResponse('KYC_SESSION_ERROR', message, 500));
    }
  };

  public kycSessionStatus = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication required', 401));
    }

    try {
      const session = await loadKycSession(userId);
      if (!session) {
        return successResponse({ status: 'none' });
      }

      let result: SessionCheckState;
      if (session.provider === 'SIMULATED') {
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { fullName: true }
        });
        result = {
          state: 'approved',
          name: user?.fullName || 'Verified User',
          message: 'Verified identity (Simulated/Dev Mode — no provider configured)'
        };
      } else if (session.provider === 'DOJAH') {
        result = session.referenceId
          ? await lookupDojahSession(session.referenceId)
          : { state: 'pending', message: 'Verification has not started yet' };
      } else if (session.provider === 'SUMSUB') {
        result = await lookupSumsubSession(userId);
      } else {
        result = { state: 'pending' };
      }

      if (result.state === 'approved') {
        const user = await prisma.user.findUnique({
          where: { id: userId },
          select: { fullName: true, email: true, phoneNumber: true }
        });
        const verifiedName = (result.name || user?.fullName || 'Kudi User').trim();
        const parsedName = splitName(verifiedName);

        // Persist User KYC approval and verified fullName FIRST before clearing session or provisioning VA
        await prisma.user.update({
          where: { id: userId },
          data: {
            kycStatus: KYCStatus.VERIFIED,
            kycTier: KYCTier.TIER_2,
            kycMethod: session.provider,
            kycRejectionReason: null,
            fullName: verifiedName,
          },
        });

        this.ledgerService.updateUserKYC(userId, KYCStatus.VERIFIED, KYCTier.TIER_2, session.provider, null);
        this.ledgerService.updateUserProfile(userId, {
          fullName: verifiedName,
          ...(parsedName.firstName ? { firstName: parsedName.firstName } : {}),
          ...(parsedName.lastName ? { lastName: parsedName.lastName } : {}),
          ...(result.dob ? { dob: result.dob } : {}),
          profileCompleted: true,
        });

        await clearKycSession(userId);

        let virtualAccount: ProvisionedVirtualAccount | null = null;
        let vaProvisioningFailed = false;
        let vaPending = false;
        let vaMessage: string | undefined;

        const activeProvider = this.getActiveNgnProviderName();
        const existingAccounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);
        const existingNgn = existingAccounts.find((a) => a.currency.toUpperCase() === 'NGN');

        if (existingNgn) {
          virtualAccount = {
            accountNumber: existingNgn.accountNumber,
            accountName: existingNgn.accountName,
            bankName: existingNgn.bankName,
            bankCode: existingNgn.bankCode,
            provider: existingNgn.provider.toUpperCase() as 'MONNIFY' | 'SQUAD' | 'BACHS',
          };
        } else {
          try {
            virtualAccount = await provisionVirtualAccountForExistingKyc({
              userId,
              email: user?.email || undefined,
              phone: user?.phoneNumber || undefined,
              fullName: verifiedName,
              firstName: parsedName.firstName || undefined,
              lastName: parsedName.lastName || undefined,
              dob: result.dob || undefined,
              activePaymentProvider: activeProvider,
            });
            try {
              await this.ledgerService.addVirtualAccount(userId, {
                accountNumber: virtualAccount.accountNumber,
                accountName: virtualAccount.accountName,
                bankName: virtualAccount.bankName,
                bankCode: virtualAccount.bankCode,
                currency: 'NGN',
                provider: virtualAccount.provider
              });
            } catch (persistErr) {
              vaProvisioningFailed = true;
              vaMessage = persistErr instanceof Error ? persistErr.message : String(persistErr);
              virtualAccount = null;
              console.error('[KYC] Virtual account provisioned after session approval but DB save failed:', vaMessage);
            }
          } catch (err) {
            if (err instanceof BachsCapabilityPendingError) {
              vaPending = true;
              vaMessage = err.message;
            } else if (err instanceof VaProvisioningError) {
              vaProvisioningFailed = true;
              vaMessage = err.message;
              console.error('[KYC] VA provisioning failed after session approval:', err.message);
            } else {
              throw err;
            }
          }
        }

        void this.ledgerService.getUserPushTokenAsync(userId).then((token) => {
          if (token) {
            return sendPushNotification(token, 'KYC_APPROVED', { tier: KYCTier.TIER_2 });
          }
        }).catch(() => {});

        return successResponse({
          status: 'approved',
          provider: session.provider,
          tier: KYCTier.TIER_2,
          name: verifiedName,
          message:
            vaMessage ??
            result.message ??
            (vaPending
              ? 'Identity verified! Your Naira virtual account is activating and will appear shortly.'
              : 'KYC Approved & Virtual Account Active'),
          virtualAccount,
          vaPending,
          vaProvisioningFailed,
          ...(vaMessage ? { vaMessage } : {})
        });
      }

      if (result.state === 'rejected') {
        const rejectionReason = result.message || 'Verification rejected by identity provider';
        await prisma.user.update({
          where: { id: userId },
          data: {
            kycStatus: KYCStatus.REJECTED,
            kycRejectionReason: rejectionReason,
          },
        }).catch(() => {});
        await this.ledgerService.refreshUserCache(userId);
        await clearKycSession(userId);

        void this.ledgerService.getUserPushTokenAsync(userId).then((token) => {
          if (token) {
            return sendPushNotification(token, 'KYC_REJECTED', { reason: rejectionReason });
          }
        }).catch(() => {});
      } else if (result.state === 'abandoned') {
        await clearKycSession(userId);
      }

      return successResponse({
        status: result.state,
        provider: session.provider,
        message: result.message,
        name: result.name ?? null
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error('[KYC] Session status check failed:', message);
      return reply.status(500).send(errorResponse('KYC_STATUS_ERROR', message, 500));
    }
  };

  public serveKycWebSdk = async (request: FastifyRequest, reply: FastifyReply) => {
    const html = (status: number, body: string) =>
      reply
        .status(status)
        .type('text/html; charset=utf-8')
        .header('Cache-Control', 'no-store')
        .header('Permissions-Policy', 'camera=(self), microphone=(self)')
        .send(
          `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:24px">${body}</body></html>`
        );

    const authUser = getAuthenticatedUser(request);
    const userId = authUser?.userId;
    if (!userId) {
      return html(401, 'Sign in to start verification.');
    }
    if (!isSumsubConfigured()) {
      return html(503, 'Verification is temporarily unavailable.');
    }

    const session = await loadKycSession(userId);
    if (!session || session.provider !== 'SUMSUB') {
      return html(404, 'No active verification session. Start verification from the app first.');
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { email: true }
    });
    const { token } = await createSumsubWebSdkSession({
      userId,
      email: user?.email || undefined
    });

    const { lang } = request.query as { lang?: string };
    return reply
      .type('text/html; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .header('Permissions-Policy', 'camera=(self), microphone=(self)')
      .send(sumsubWebSdkHtml(token, lang));
  };
}
