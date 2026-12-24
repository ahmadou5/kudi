import crypto from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { CustodyManager } from '@kudi/chains';
import { prisma } from '@kudi/database';
import { LedgerService, UserRecord } from '../../services/ledgerService';
import { RateService } from '../../services/rateService';
import { successResponse, errorResponse } from '../../utils/response';
import {
  signAccessToken,
  signRefreshToken,
  revokeTokenJti,
  isTokenRevoked,
  type JwtTokenType
} from '../../utils/jwt';
import {
  verifyPinAsync,
  hashPasswordAsync,
  verifyPasswordAsync
} from '../../utils/hash';
import { checkPinLockout, clearPinFailures, recordPinFailure } from '../../utils/pinLockout';
import { getAuthenticatedUser } from '../../utils/authGuards';

import { sendOTPEmail } from '../../services/emailService';
import { sendPushNotification } from '../../lib/notifications';
import { attributeReferral } from '../referral/referral.controller';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PIN_REGEX = /^\d{4,6}$/;
const MAX_OTP_ATTEMPTS = 5;

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function checkAccountRestriction(status?: string): { blocked: boolean; code: string; message: string; httpStatus: number } {
  const normalized = String(status || 'ACTIVE').toUpperCase();
  if (normalized === 'SUSPENDED') {
    return { blocked: true, code: 'ACCOUNT_SUSPENDED', message: 'This account has been suspended', httpStatus: 403 };
  }
  if (normalized === 'FROZEN') {
    return {
      blocked: true,
      code: 'ACCOUNT_FROZEN',
      message: 'This account has been temporarily frozen. Contact support for assistance.',
      httpStatus: 403
    };
  }
  if (normalized === 'DELETED') {
    return { blocked: true, code: 'ACCOUNT_DELETED', message: 'This account has been deleted', httpStatus: 403 };
  }
  return { blocked: false, code: '', message: '', httpStatus: 200 };
}

interface PrivyJwk {
  kid?: string;
  kty: string;
  crv?: string;
  x?: string;
  y?: string;
  alg?: string;
}

let cachedPrivyJwks: { keys: PrivyJwk[]; fetchedAt: number } | null = null;
const JWKS_TTL_MS = 60 * 60 * 1000;

async function getPrivyJwks(appId: string, forceRefresh = false): Promise<PrivyJwk[]> {
  if (!forceRefresh && cachedPrivyJwks && Date.now() - cachedPrivyJwks.fetchedAt < JWKS_TTL_MS) {
    return cachedPrivyJwks.keys;
  }
  const res = await fetch(`https://auth.privy.io/api/v1/apps/${encodeURIComponent(appId)}/jwks.json`, {
    signal: AbortSignal.timeout(5000)
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch Privy JWKS: HTTP ${res.status}`);
  }
  const data = (await res.json()) as { keys?: PrivyJwk[] };
  const keys = Array.isArray(data.keys) ? data.keys : [];
  if (keys.length > 0) {
    cachedPrivyJwks = { keys, fetchedAt: Date.now() };
  }
  return keys;
}

async function verifyPrivyAccessToken(token: string): Promise<{ sub: string; appId: string } | null> {
  const appId = process.env.PRIVY_APP_ID?.trim().replace(/^['"]|['"]$/g, '');
  if (!appId || !token) {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: { iss?: string; aud?: string | string[]; sub?: string; exp?: number; nbf?: number };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return null;
  }

  if (header.alg !== 'ES256' || payload.iss !== 'privy.io') return null;
  const audValid = Array.isArray(payload.aud) ? payload.aud.includes(appId) : payload.aud === appId;
  if (!audValid || !payload.sub) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) return null;
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) return null;

  let refreshedJwks = false;
  let keys = await getPrivyJwks(appId, false);
  let jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  if (!jwk) {
    keys = await getPrivyJwks(appId, true);
    refreshedJwks = true;
    jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  }
  if (!jwk) return null;

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const verifyWithJwk = (key: PrivyJwk) => {
    const publicKey = crypto.createPublicKey({ key: key as any, format: 'jwk' });
    return crypto.verify('sha256', signingInput, { key: publicKey, dsaEncoding: 'ieee-p1363' }, signature);
  };

  let verified = verifyWithJwk(jwk);
  if (!verified && !refreshedJwks) {
    keys = await getPrivyJwks(appId, true);
    const freshJwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
    if (freshJwk) {
      verified = verifyWithJwk(freshJwk);
    }
  }
  if (!verified) return null;

  return { sub: payload.sub, appId };
}

async function fetchPrivyUserContacts(privyUserId: string): Promise<{ emails: string[]; phones: string[] } | null> {
  const appId = process.env.PRIVY_APP_ID?.trim().replace(/^['"]|['"]$/g, '');
  const appSecret = process.env.PRIVY_APP_SECRET?.trim().replace(/^['"]|['"]$/g, '');
  if (!appId || !appSecret) return null;

  try {
    const basic = Buffer.from(`${appId}:${appSecret}`).toString('base64');
    const res = await fetch(`https://auth.privy.io/api/v1/users/${encodeURIComponent(privyUserId)}`, {
      headers: {
        Authorization: `Basic ${basic}`,
        'privy-app-id': appId
      },
      signal: AbortSignal.timeout(5000)
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      linked_accounts?: Array<{ type?: string; address?: string; number?: string }>;
    };
    const accounts = Array.isArray(data.linked_accounts) ? data.linked_accounts : [];
    const emails = accounts
      .filter((a) => a.type === 'email' && typeof a.address === 'string')
      .map((a) => a.address!.trim().toLowerCase());
    const phones = accounts
      .filter((a) => a.type === 'phone' && typeof a.number === 'string')
      .map((a) => a.number!.trim());
    return { emails, phones };
  } catch {
    return null;
  }
}

type PublicUser = Omit<UserRecord, 'pinHash' | 'passwordHash'> & { hasPin: boolean };

const toPublicUser = (user: UserRecord): PublicUser => {
  const { pinHash, passwordHash: _passwordHash, ...rest } = user;
  return { ...rest, hasPin: !!pinHash };
};

export class AuthController {
  private stellarProvisionInFlight = new Map<string, Promise<Array<{ chain: string; address: string; metadata?: Record<string, any> }>>>();

  constructor(
    private custodyManager: CustodyManager,
    private ledgerService: LedgerService,
    private rateService: RateService
  ) {}

  private async ensureStellarWallet(
    userId: string,
    wallets: Array<{ chain: string; address: string; privyWalletId?: string; metadata?: Record<string, any> }>
  ): Promise<Array<{ chain: string; address: string; privyWalletId?: string; metadata?: Record<string, any> }>> {
    const hasStellar = wallets.some(
      (w) => w.chain?.toLowerCase().includes('stellar') || /^G[A-Z2-7]{55}$/.test(w.address || '')
    );
    if (hasStellar) return wallets;

    const existingPromise = this.stellarProvisionInFlight.get(userId);
    if (existingPromise) return existingPromise;

    const task = (async () => {
      try {
        const custodyProvider = this.custodyManager.getActiveProvider();
        const stellarWallet = await custodyProvider.generateWallet(userId, 'stellar');
        const nextWallets = [...wallets, stellarWallet];
        this.ledgerService.setUserWallets(userId, nextWallets);
        return nextWallets;
      } catch (err) {
        console.warn(
          `[Auth] Lazy Stellar wallet backfill skipped for ${userId}:`,
          err instanceof Error ? err.message : err
        );
        return wallets;
      } finally {
        this.stellarProvisionInFlight.delete(userId);
      }
    })();

    this.stellarProvisionInFlight.set(userId, task);
    return task;
  }

  public sendPrivyOTP = async (request: FastifyRequest, reply: FastifyReply) => {
    const { email } = (request.body || {}) as { email?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail)) {
      return reply.status(400).send(errorResponse('INVALID_EMAIL', 'Valid email address is required'));
    }

    if (!request.server.redis) {
      return reply.status(503).send(errorResponse('OTP_SERVICE_UNAVAILABLE', 'OTP verification service is temporarily unavailable', 503));
    }

    const generatedOtp = crypto.randomInt(100000, 1000000).toString();
    if (process.env.NODE_ENV !== 'production') {
      console.log(`[OTP Engine] OTP Code for ${cleanEmail}: ${generatedOtp}`);
    }

    try {
      await request.server.redis.set(`otp:${cleanEmail}`, generatedOtp, 'EX', 600);
      await request.server.redis.del(`otp:attempts:${cleanEmail}`);
    } catch (err: any) {
      console.error('[Redis OTP Cache Error]', err?.message);
      return reply.status(503).send(errorResponse('OTP_SERVICE_UNAVAILABLE', 'OTP verification service is temporarily unavailable', 503));
    }

    // Await email delivery so callers are notified immediately on email transport failure
    const sent = await sendOTPEmail({ toEmail: cleanEmail, otpCode: generatedOtp });
    if (!sent && process.env.NODE_ENV === 'production') {
      await request.server.redis.del(`otp:${cleanEmail}`).catch(() => {});
      return reply.status(502).send(
        errorResponse('EMAIL_DELIVERY_FAILED', 'Could not send verification email. Please try again shortly.', 502)
      );
    }

    return successResponse(
      { email: cleanEmail, sent },
      sent
        ? 'OTP verification code sent to your email'
        : 'OTP generated (no email transport configured in development)'
    );
  };

  public verifyPrivyOTP = async (request: FastifyRequest, reply: FastifyReply) => {
    const { email, code, referralCode } = (request.body || {}) as { email?: string; code?: string; referralCode?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanCode = typeof code === 'string' ? code.trim() : '';

    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || !/^\d{6}$/.test(cleanCode)) {
      return reply.status(400).send(errorResponse('INVALID_OTP_PAYLOAD', 'Valid email and 6-digit OTP code are required'));
    }

    if (!request.server.redis) {
      return reply.status(503).send(errorResponse('OTP_SERVICE_UNAVAILABLE', 'OTP verification service is temporarily unavailable', 503));
    }

    const otpKey = `otp:${cleanEmail}`;
    const attemptsKey = `otp:attempts:${cleanEmail}`;

    try {
      const storedOtp = await request.server.redis.get(otpKey);
      if (!storedOtp) {
        return reply.status(400).send(errorResponse('INVALID_OTP', 'Verification code has expired or was not requested'));
      }

      if (!timingSafeStringEqual(storedOtp, cleanCode)) {
        const attempts = await request.server.redis.incr(attemptsKey);
        await request.server.redis.expire(attemptsKey, 600);
        if (attempts >= MAX_OTP_ATTEMPTS) {
          await request.server.redis.del(otpKey, attemptsKey);
          return reply.status(429).send(errorResponse('TOO_MANY_ATTEMPTS', 'Too many failed attempts. Please request a new code.', 429));
        }
        return reply.status(400).send(errorResponse('INVALID_OTP', 'The verification code entered is incorrect'));
      }

      await request.server.redis.del(otpKey, attemptsKey);
    } catch (err: any) {
      console.error('[Redis Verification Error]', err?.message);
      return reply.status(503).send(errorResponse('OTP_SERVICE_UNAVAILABLE', 'OTP verification service is temporarily unavailable', 503));
    }

    const privyUserId = `privy_usr_email_${cleanEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;

    let user = await this.ledgerService.findOrFetchUserByIdentifier(privyUserId, cleanEmail);
    const userId = user ? user.id : `usr_${crypto.randomUUID()}`;

    if (!user) {
      user = this.ledgerService.registerUser(userId, undefined, cleanEmail, privyUserId);
      await this.ledgerService.syncUserToDb(user, true);
      if (referralCode) void attributeReferral(referralCode, user.id);
    }

    const restriction = checkAccountRestriction(user.status);
    if (restriction.blocked) {
      return reply.status(restriction.httpStatus).send(errorResponse(restriction.code, restriction.message, restriction.httpStatus));
    }

    let userWallets = user.wallets && user.wallets.length > 0 ? user.wallets : null;

    if (!userWallets) {
      const custodyProvider = this.custodyManager.getActiveProvider();
      const solanaWallet = await custodyProvider.generateWallet(user.id, 'solana');
      const monadWallet = await custodyProvider.generateWallet(user.id, 'monad-testnet');
      userWallets = [solanaWallet, monadWallet];
      try {
        const stellarWallet = await custodyProvider.generateWallet(user.id, 'stellar');
        userWallets.push(stellarWallet);
      } catch (err) {
        console.warn(`[Auth] Stellar wallet provisioning skipped for ${user.id}:`, err instanceof Error ? err.message : err);
      }
      this.ledgerService.setUserWallets(user.id, userWallets);
    } else {
      userWallets = await this.ensureStellarWallet(user.id, userWallets);
    }

    const payload = { userId: user.id, email: user.email, role: user.role || 'USER' };
    const accessToken = signAccessToken(request.server, payload);
    const refreshToken = signRefreshToken(request.server, payload);

    return successResponse({
      user: toPublicUser(user),
      wallets: userWallets,
      accessToken,
      refreshToken
    }, 'Email OTP verified successfully');
  };

  public authenticatePrivy = async (request: FastifyRequest, reply: FastifyReply) => {
    const { privyToken, email, phoneNumber, referralCode } = (request.body || {}) as {
      privyToken?: string;
      privyUserId?: string;
      email?: string;
      phoneNumber?: string;
      referralCode?: string;
    };

    const authHeader = request.headers.authorization;
    const bearerToken =
      typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : undefined;
    const rawToken = (privyToken || bearerToken || '').trim();

    if (!rawToken) {
      return reply.status(401).send(errorResponse('INVALID_PRIVY_TOKEN', 'A valid Privy access token is required', 401));
    }

    let verified: { sub: string; appId: string } | null = null;
    try {
      verified = await verifyPrivyAccessToken(rawToken);
    } catch (err: any) {
      console.error('[Auth] Privy token verification failed:', err?.message || err);
      return reply.status(503).send(errorResponse('PRIVY_VERIFICATION_UNAVAILABLE', 'Unable to verify Privy session right now', 503));
    }

    if (!verified?.sub) {
      return reply.status(401).send(errorResponse('INVALID_PRIVY_TOKEN', 'Invalid or expired Privy access token', 401));
    }

    const verifiedPrivyUserId = verified.sub;
    let verifiedEmail: string | undefined;
    let verifiedPhone: string | undefined;

    const privyContacts = await fetchPrivyUserContacts(verifiedPrivyUserId);
    const requestedEmail = typeof email === 'string' && EMAIL_REGEX.test(email.trim().toLowerCase())
      ? email.trim().toLowerCase()
      : undefined;
    const requestedPhone = typeof phoneNumber === 'string' && phoneNumber.trim().length >= 7
      ? phoneNumber.trim()
      : undefined;

    if (privyContacts) {
      if (requestedEmail && privyContacts.emails.includes(requestedEmail)) {
        verifiedEmail = requestedEmail;
      } else {
        verifiedEmail = privyContacts.emails[0];
      }
      if (requestedPhone && privyContacts.phones.includes(requestedPhone)) {
        verifiedPhone = requestedPhone;
      } else {
        verifiedPhone = privyContacts.phones[0];
      }
    }

    let user = await this.ledgerService.findOrFetchUserByIdentifier(verifiedPrivyUserId, verifiedEmail, verifiedPhone);
    const userId = user ? user.id : `usr_${crypto.randomUUID()}`;

    if (!user) {
      user = this.ledgerService.registerUser(userId, verifiedPhone, verifiedEmail, verifiedPrivyUserId);
      await this.ledgerService.syncUserToDb(user, true);
      if (referralCode) void attributeReferral(referralCode, user.id);
    }

    const restriction = checkAccountRestriction(user.status);
    if (restriction.blocked) {
      return reply.status(restriction.httpStatus).send(errorResponse(restriction.code, restriction.message, restriction.httpStatus));
    }

    let userWallets = user.wallets && user.wallets.length > 0 ? user.wallets : null;

    if (!userWallets) {
      const custodyProvider = this.custodyManager.getActiveProvider();
      const solanaWallet = await custodyProvider.generateWallet(user.id, 'solana');
      const monadWallet = await custodyProvider.generateWallet(user.id, 'monad-testnet');
      userWallets = [solanaWallet, monadWallet];
      try {
        const stellarWallet = await custodyProvider.generateWallet(user.id, 'stellar');
        userWallets.push(stellarWallet);
      } catch (err) {
        console.warn(`[Auth] Stellar wallet provisioning skipped for ${user.id}:`, err instanceof Error ? err.message : err);
      }
      this.ledgerService.setUserWallets(user.id, userWallets);
    } else {
      userWallets = await this.ensureStellarWallet(user.id, userWallets);
    }

    const payload = { userId: user.id, email: user.email, phoneNumber: user.phoneNumber, role: user.role || 'USER' };
    const accessToken = signAccessToken(request.server, payload);
    const refreshToken = signRefreshToken(request.server, payload);

    return successResponse({
      user: toPublicUser(user),
      wallets: userWallets,
      accessToken,
      refreshToken
    }, 'Authentication successful');
  };

  public refreshToken = async (request: FastifyRequest, reply: FastifyReply) => {
    const { refreshToken } = (request.body || {}) as { refreshToken?: string };
    if (!refreshToken) {
      return reply.status(400).send(errorResponse('MISSING_TOKEN', 'Refresh token required'));
    }

    let decoded: { userId: string; email?: string; phoneNumber?: string; type?: JwtTokenType; jti?: string };
    try {
      decoded = request.server.jwt.verify(refreshToken);
    } catch {
      return reply.status(401).send(errorResponse('INVALID_REFRESH_TOKEN', 'Invalid or expired refresh token', 401));
    }

    // Reject access tokens sent to /auth/refresh
    if (decoded.type !== 'refresh') {
      return reply.status(401).send(errorResponse('INVALID_TOKEN_TYPE', 'A refresh token is required for token refresh', 401));
    }

    if (decoded.jti && (await isTokenRevoked(request.server, decoded.jti))) {
      return reply.status(401).send(errorResponse('TOKEN_REVOKED', 'Refresh token has been revoked. Please sign in again.', 401));
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, email: true, phoneNumber: true, role: true, status: true }
    });
    if (!dbUser || dbUser.status === 'DELETED') {
      return reply.status(401).send(errorResponse('USER_NOT_FOUND', 'Account no longer exists. Please sign in again.', 401));
    }

    const restriction = checkAccountRestriction(dbUser.status);
    if (restriction.blocked) {
      return reply.status(restriction.httpStatus).send(errorResponse(restriction.code, restriction.message, restriction.httpStatus));
    }

    const newAccessToken = signAccessToken(request.server, {
      userId: dbUser.id,
      email: dbUser.email || undefined,
      phoneNumber: dbUser.phoneNumber || undefined,
      role: dbUser.role || 'USER'
    });
    return successResponse({ accessToken: newAccessToken }, 'Token refreshed successfully');
  };

  public logout = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    if (!authUser?.userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (authUser.jti) {
      const remaining = authUser.exp ? Math.max(60, authUser.exp - nowSec) : 24 * 60 * 60;
      await revokeTokenJti(request.server, authUser.jti, remaining);
    }

    const body = (request.body || {}) as { refreshToken?: string };
    if (body.refreshToken) {
      try {
        const decodedRefresh = request.server.jwt.verify<{ jti?: string; exp?: number; userId?: string }>(body.refreshToken);
        if (decodedRefresh?.jti && decodedRefresh.userId === authUser.userId) {
          const remaining = decodedRefresh.exp ? Math.max(60, decodedRefresh.exp - nowSec) : 30 * 24 * 60 * 60;
          await revokeTokenJti(request.server, decodedRefresh.jti, remaining);
        }
      } catch {
        // Ignore invalid/already-expired refresh token during logout
      }
    }

    return successResponse({ loggedOut: true }, 'Logged out successfully');
  };

  public registerUser = async (request: FastifyRequest, reply: FastifyReply) => {
    const { phoneNumber, email, referralCode } = (request.body || {}) as { phoneNumber?: string; email?: string; referralCode?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : undefined;
    const cleanPhone = typeof phoneNumber === 'string' ? phoneNumber.trim() : undefined;

    if (!cleanEmail && !cleanPhone) {
      return reply.status(400).send(errorResponse('INVALID_PAYLOAD', 'A valid email or phone number is required', 400));
    }
    if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
      return reply.status(400).send(errorResponse('INVALID_EMAIL', 'Valid email address is required', 400));
    }

    let user = await this.ledgerService.findOrFetchUserByIdentifier(undefined, cleanEmail, cleanPhone);
    let userWallets = user?.wallets && user.wallets.length > 0 ? user.wallets : null;

    if (!user) {
      const userId = `usr_${crypto.randomUUID()}`;
      user = this.ledgerService.registerUser(userId, cleanPhone, cleanEmail);
      await this.ledgerService.syncUserToDb(user, true);
      if (referralCode) void attributeReferral(referralCode, user.id);

      const custodyProvider = this.custodyManager.getActiveProvider();
      const solanaWallet = await custodyProvider.generateWallet(user.id, 'solana');
      const monadWallet = await custodyProvider.generateWallet(user.id, 'monad-testnet');
      userWallets = [solanaWallet, monadWallet];
      try {
        const stellarWallet = await custodyProvider.generateWallet(user.id, 'stellar');
        userWallets.push(stellarWallet);
      } catch (err) {
        console.warn(`[Auth] Stellar wallet provisioning skipped for ${user.id}:`, err instanceof Error ? err.message : err);
      }
      this.ledgerService.setUserWallets(user.id, userWallets);
    }

    return successResponse({
      user: toPublicUser(user),
      wallets: userWallets
    });
  };

  public setPin = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { pin, currentPin } = (request.body || {}) as { pin?: string; currentPin?: string };
    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const cleanPin = typeof pin === 'string' ? pin.trim() : '';
    if (!PIN_REGEX.test(cleanPin)) {
      return reply.status(400).send(errorResponse('INVALID_PIN', 'PIN must be strictly 4 to 6 numeric digits', 400));
    }

    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    // Require currentPin verification if the user already has a PIN set
    if (user.pinHash) {
      const lockout = await checkPinLockout(request.server, userId);
      if (lockout.locked) {
        return reply.status(429).send(
          errorResponse(
            'PIN_LOCKED',
            `Too many failed PIN attempts. Try again in ${Math.ceil((lockout.retryAfterSec || 900) / 60)} minute(s).`,
            429
          )
        );
      }

      const validCurrent = await verifyPinAsync(String(currentPin || '').trim(), user.pinHash);
      if (!validCurrent) {
        const fail = await recordPinFailure(request.server, userId);
        if (fail.locked) {
          return reply.status(429).send(
            errorResponse('PIN_LOCKED', 'Too many failed PIN attempts. Your PIN has been locked for 15 minutes.', 429)
          );
        }
        return reply.status(401).send(
          errorResponse('CURRENT_PIN_REQUIRED', 'Your current transaction PIN is required to set a new PIN', 401)
        );
      }
      await clearPinFailures(request.server, userId);
    }

    await this.ledgerService.setUserPinAsync(userId, cleanPin);
    return successResponse(null, 'Transaction PIN set successfully');
  };

  public verifyPin = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { pin } = (request.body || {}) as { pin?: string };
    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }

    const lockout = await checkPinLockout(request.server, userId);
    if (lockout.locked) {
      return reply.status(429).send(
        errorResponse(
          'PIN_LOCKED',
          `Too many failed PIN attempts. Try again in ${Math.ceil((lockout.retryAfterSec || 900) / 60)} minute(s).`,
          429
        )
      );
    }

    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    const isValid = await verifyPinAsync(String(pin || '').trim(), user.pinHash);
    if (!isValid) {
      const fail = await recordPinFailure(request.server, userId);
      if (fail.locked) {
        return reply.status(429).send(
          errorResponse('PIN_LOCKED', 'Too many failed PIN attempts. Your PIN has been locked for 15 minutes.', 429)
        );
      }
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect PIN', 401));
    }

    await clearPinFailures(request.server, userId);
    return successResponse({ verified: true }, 'PIN verified successfully');
  };

  public getUserProfile = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }
    const balance = await this.ledgerService.getBalanceAsync(userId);
    const virtualAccounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);

    let wallets = user.wallets && user.wallets.length > 0 ? user.wallets : null;
    if (!wallets) {
      const custodyProvider = this.custodyManager.getActiveProvider();
      const solanaWallet = await custodyProvider.generateWallet(userId, 'solana');
      const monadWallet = await custodyProvider.generateWallet(userId, 'monad-testnet');
      wallets = [solanaWallet, monadWallet];
      try {
        const stellarWallet = await custodyProvider.generateWallet(userId, 'stellar');
        wallets.push(stellarWallet);
      } catch (err) {
        console.warn(`[Auth] Stellar wallet provisioning skipped for ${userId}:`, err instanceof Error ? err.message : err);
      }
      this.ledgerService.setUserWallets(userId, wallets);
    } else {
      wallets = await this.ensureStellarWallet(userId, wallets);
    }

    return successResponse({
      user: toPublicUser(user),
      balanceUSDC: balance,
      balanceNGN: balance * this.rateService.getCurrentRate(),
      wallets,
      virtualAccounts
    }, 'User profile retrieved successfully');
  };

  public updateUserProfile = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const { fullName, firstName, lastName, username, dob, avatarUrl, profileCompleted } = (request.body || {}) as {
      fullName?: string;
      firstName?: string;
      lastName?: string;
      username?: string;
      dob?: string;
      avatarUrl?: string;
      profileCompleted?: boolean;
    };

    const existing = await this.ledgerService.getUserAsync(userId);
    if (!existing) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    const updatedUser = this.ledgerService.updateUserProfile(userId, { fullName, firstName, lastName, username, dob, avatarUrl, profileCompleted });
    return successResponse({ user: toPublicUser(updatedUser) }, 'User profile updated successfully');
  };

  public deleteAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    if (!userId) {
      return reply.status(400).send(errorResponse('INVALID_USER_ID', 'User ID is required', 400));
    }

    const user = await this.ledgerService.getUserAsync(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found', 404));
    }

    // Require PIN verification if the user has a PIN configured
    if (user.pinHash) {
      const lockout = await checkPinLockout(request.server, userId);
      if (lockout.locked) {
        return reply.status(429).send(
          errorResponse('PIN_LOCKED', 'Too many failed PIN attempts. Try again later.', 429)
        );
      }

      const bodyPin = (request.body as { pin?: string } | undefined)?.pin;
      const headerPin = request.headers['x-transaction-pin'] as string | undefined;
      const providedPin = String(bodyPin || headerPin || '').trim();
      const valid = await verifyPinAsync(providedPin, user.pinHash);
      if (!valid) {
        await recordPinFailure(request.server, userId);
        return reply.status(401).send(
          errorResponse('INVALID_PIN', 'Valid transaction PIN is required to delete your account', 401)
        );
      }
      await clearPinFailures(request.server, userId);
    }

    // Check ALL currency balances AND reservedUSDC across all BalanceAccount rows
    const balanceRows = await prisma.balanceAccount.findMany({
      where: { userId },
      select: { asset: true, availableUSDC: true, reservedUSDC: true },
    });
    for (const row of balanceRows) {
      const available = Number(row.availableUSDC || 0);
      const reserved = Number(row.reservedUSDC || 0);
      if (available > 0.01 || reserved > 0.001) {
        return reply.status(400).send(
          errorResponse(
            'NON_ZERO_BALANCE',
            `You still have ${available.toFixed(2)} ${row.asset} (reserved: ${reserved.toFixed(2)}) in your wallet. Please withdraw all funds before deleting your account.`,
            400
          )
        );
      }
    }

    // Check pending withdrawals and pending spend transactions
    const [pendingWithdrawals, pendingSpends] = await Promise.all([
      prisma.withdrawal.count({
        where: { userId, status: { in: ['PENDING', 'PROCESSING', 'BROADCAST'] } },
      }),
      prisma.spendTransaction.count({
        where: { userId, status: { in: ['PENDING', 'PROCESSING', 'pending', 'processing'] } },
      }),
    ]);

    if (pendingWithdrawals > 0 || pendingSpends > 0) {
      return reply.status(400).send(
        errorResponse(
          'PENDING_TRANSACTIONS',
          'You have pending withdrawals or bank payouts in progress. Wait for them to settle before deleting your account.',
          400
        )
      );
    }

    try {
      await this.ledgerService.deleteUser(userId);
      const authUser = getAuthenticatedUser(request);
      if (authUser?.jti) {
        await revokeTokenJti(request.server, authUser.jti, 24 * 60 * 60);
      }
      return successResponse({ deletedUserId: userId }, 'Account deleted successfully');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to delete account';
      return reply.status(500).send(errorResponse('DELETE_ACCOUNT_FAILED', msg, 500));
    }
  };

  public registerPushToken = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { token } = (request.body || {}) as { token?: string };
    if (!token) {
      return reply.status(400).send(errorResponse('MISSING_TOKEN', 'Push notification token is required'));
    }
    const targetUserId = authUser?.userId;
    if (!targetUserId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    this.ledgerService.saveUserPushToken(targetUserId, token);
    return successResponse({ registered: true, userId: targetUserId }, 'Push token registered successfully');
  };

  public testPushNotification = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId, title, body } = (request.body || {}) as { userId?: string; title?: string; body?: string };
    const targetUserId = typeof userId === 'string' ? userId.trim() : '';
    if (!targetUserId) {
      return reply.status(400).send(errorResponse('MISSING_USER_ID', 'userId is required to send a test push notification', 400));
    }
    const pushToken = await this.ledgerService.getUserPushTokenAsync(targetUserId);
    if (!pushToken) {
      return reply.status(400).send(errorResponse('NO_PUSH_TOKEN', 'No push token registered for user', 400));
    }
    const result = await sendPushNotification(pushToken, 'DEPOSIT_RECEIVED', {
      amountUSDC: 10,
      title: title || 'Test Push Notification',
      body: body || 'Push notifications are active on Kudi!'
    });
    return successResponse(result, 'Test notification dispatched');
  };

  public getUserNotifications = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const notifications = await this.ledgerService.getUserNotifications(userId);
    const unreadCount = notifications.filter(n => !n.read).length;
    return successResponse({
      data: notifications,
      unreadCount
    }, 'Notifications retrieved');
  };

  public markNotificationRead = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId, notificationId } = request.params as { userId: string; notificationId: string };
    const updated = await this.ledgerService.markNotificationRead(userId, notificationId);
    return successResponse({ updated }, 'Notification marked read');
  };

  public markAllNotificationsRead = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const count = await this.ledgerService.markAllNotificationsRead(userId);
    return successResponse({ updated: count }, 'All notifications marked read');
  };

  public setupAdmin = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = (request.body || {}) as { email?: string; password?: string; setupToken?: string; fullName?: string };
    const cleanEmail = body.email?.trim().toLowerCase();
    const password = body.password || '';
    const providedToken = body.setupToken || (request.headers['x-setup-token'] as string | undefined) || '';
    const setupToken = process.env.SETUP_ADMIN_TOKEN?.trim() || '';

    if (!setupToken) {
      return reply.status(503).send(errorResponse('SETUP_NOT_CONFIGURED', 'Admin setup is disabled', 503));
    }
    if (!providedToken || !timingSafeStringEqual(providedToken, setupToken)) {
      return reply.status(401).send(errorResponse('INVALID_SETUP_TOKEN', 'Invalid setup token', 401));
    }
    if (!cleanEmail || !EMAIL_REGEX.test(cleanEmail) || password.length < 12) {
      return reply.status(400).send(errorResponse('INVALID_ADMIN_SETUP', 'Valid email and password with at least 12 characters are required', 400));
    }

    // One-time bootstrap guard: block re-running setup-admin once an active admin exists
    // unless explicitly opted in via ALLOW_ADMIN_RESET=true
    const existingAdminCount = await prisma.user.count({
      where: { role: 'ADMIN', status: { not: 'DELETED' } },
    });
    if (existingAdminCount > 0 && process.env.ALLOW_ADMIN_RESET !== 'true') {
      return reply.status(409).send(
        errorResponse(
          'ADMIN_ALREADY_CONFIGURED',
          'An administrator account has already been configured. Set ALLOW_ADMIN_RESET=true only for intentional recovery.',
          409
        )
      );
    }

    const passwordHash = await hashPasswordAsync(password);
    const existing = await prisma.user.findFirst({ where: { email: cleanEmail } });
    const user = existing
      ? await prisma.user.update({
          where: { id: existing.id },
          data: {
            fullName: body.fullName || existing.fullName || cleanEmail.split('@')[0],
            passwordHash,
            role: 'ADMIN',
            status: 'ACTIVE',
            kycStatus: 'VERIFIED',
            kycTier: 'TIER_2'
          }
        })
      : await prisma.user.create({
          data: {
            id: `usr_admin_${crypto.randomUUID()}`,
            email: cleanEmail,
            fullName: body.fullName || cleanEmail.split('@')[0],
            passwordHash,
            role: 'ADMIN',
            status: 'ACTIVE',
            kycStatus: 'VERIFIED',
            kycTier: 'TIER_2'
          }
        });

    await prisma.adminAuditLog.create({
      data: {
        actorId: user.id,
        actorEmail: user.email,
        action: existing ? 'ADMIN_SETUP_UPDATED' : 'ADMIN_SETUP_CREATED',
        targetType: 'USER',
        targetId: user.id,
        details: JSON.stringify({ email: user.email, ip: request.ip }),
      },
    }).catch(() => {});

    void this.ledgerService.refreshUserCache(user.id);

    const payload = { userId: user.id, email: user.email || undefined, phoneNumber: user.phoneNumber || undefined, role: user.role || 'ADMIN' };
    return successResponse({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
        kycTier: user.kycTier,
        kycStatus: user.kycStatus
      },
      tokens: {
        accessToken: signAccessToken(request.server, payload),
        refreshToken: signRefreshToken(request.server, payload)
      }
    }, existing ? 'Admin user updated' : 'Admin user created');
  };

  public login = async (request: FastifyRequest, reply: FastifyReply) => {
    const body = request.body as { email?: string; identifier?: string; password?: string };
    const rawIdentifier = (body?.email || body?.identifier || '').trim();
    const password = body?.password;

    if (!rawIdentifier || !password) {
      return reply.status(400).send(errorResponse('INVALID_PAYLOAD', 'Email/identifier and password are required', 400));
    }

    const cleanEmail = rawIdentifier.includes('@') ? rawIdentifier.toLowerCase() : undefined;
    const cleanPhone = !rawIdentifier.includes('@') ? rawIdentifier : undefined;

    let user = await this.ledgerService.findOrFetchUserByIdentifier(undefined, cleanEmail, cleanPhone);

    if (!user || !user.passwordHash || !(await verifyPasswordAsync(password, user.passwordHash))) {
      return reply.status(401).send(errorResponse('INVALID_CREDENTIALS', 'Invalid email or password', 401));
    }

    const restriction = checkAccountRestriction(user.status);
    if (restriction.blocked) {
      return reply.status(restriction.httpStatus).send(errorResponse(restriction.code, restriction.message, restriction.httpStatus));
    }

    const payload = { userId: user.id, email: user.email, phoneNumber: user.phoneNumber, role: user.role || 'USER' };
    const accessToken = signAccessToken(request.server, payload);
    const refreshToken = signRefreshToken(request.server, payload);

    return successResponse({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName || user.email?.split('@')[0] || 'User',
        role: user.role || 'USER',
        status: user.status || 'ACTIVE',
        kycTier: user.kycTier,
        kycStatus: user.kycStatus
      },
      tokens: {
        accessToken,
        refreshToken
      }
    }, 'Login successful');
  };
}
