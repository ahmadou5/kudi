import crypto from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { CustodyManager } from '@kudi/chains';
import { prisma } from '@kudi/database';
import { LedgerService, UserRecord } from '../../services/ledgerService';
import { RateService } from '../../services/rateService';
import { successResponse, errorResponse } from '../../utils/response';
import { signAccessToken, signRefreshToken } from '../../utils/jwt';
import { verifyPin, hashPassword, verifyPassword } from '../../utils/hash';
import { getAuthenticatedUser } from '../../utils/authGuards';

import { sendOTPEmail } from '../../services/emailService';
import { sendPushNotification } from '../../lib/notifications';
import { attributeReferral } from '../referral/referral.controller';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_OTP_ATTEMPTS = 5;

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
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
    console.warn(`[Auth] Privy token rejected: ${!appId ? 'missing_privy_app_id' : 'missing_token'}`);
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 3) {
    console.warn(`[Auth] Privy token rejected: malformed_jwt (parts=${parts.length})`);
    return null;
  }
  const [headerB64, payloadB64, sigB64] = parts;

  let header: { alg?: string; kid?: string };
  let payload: { iss?: string; aud?: string | string[]; sub?: string; exp?: number; nbf?: number };
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    console.warn('[Auth] Privy token rejected: json_decode_failed');
    return null;
  }

  if (header.alg !== 'ES256') {
    console.warn(`[Auth] Privy token rejected: unsupported_alg (${header.alg})`);
    return null;
  }
  if (payload.iss !== 'privy.io') {
    console.warn(`[Auth] Privy token rejected: invalid_iss (${payload.iss})`);
    return null;
  }
  const audValid = Array.isArray(payload.aud) ? payload.aud.includes(appId) : payload.aud === appId;
  if (!audValid || !payload.sub) {
    console.warn(`[Auth] Privy token rejected: aud_or_sub_mismatch (tokenAud=${JSON.stringify(payload.aud)}, serverAppId=${appId}, hasSub=${Boolean(payload.sub)})`);
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec - 30) {
    console.warn(`[Auth] Privy token rejected: expired (exp=${payload.exp}, now=${nowSec}, diffSec=${typeof payload.exp === 'number' ? payload.exp - nowSec : 'nan'})`);
    return null;
  }
  if (typeof payload.nbf === 'number' && payload.nbf > nowSec + 30) {
    console.warn(`[Auth] Privy token rejected: not_yet_valid (nbf=${payload.nbf}, now=${nowSec})`);
    return null;
  }

  let refreshedJwks = false;
  let keys = await getPrivyJwks(appId, false);
  let jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  if (!jwk) {
    keys = await getPrivyJwks(appId, true);
    refreshedJwks = true;
    jwk = header.kid ? keys.find((k) => k.kid === header.kid) : keys[0];
  }
  if (!jwk) {
    console.warn(`[Auth] Privy token rejected: kid_not_found (kid=${header.kid}, availableKids=${keys.map((k) => k.kid).join(',')})`);
    return null;
  }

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
  if (!verified) {
    console.warn(`[Auth] Privy token rejected: signature_invalid (kid=${header.kid})`);
    return null;
  }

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

  /**
   * Lazily backfills a Stellar deposit wallet (Option A: Privy server wallet + CAP-33
   * reserve sponsorship) for existing users who only have Solana/EVM wallets.
   * Deduplicated in-flight per userId so concurrent profile/login calls never create duplicates.
   */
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
      console.log(`[OTP Engine] 🔑 OTP Code for ${cleanEmail}: ${generatedOtp}`);
    }

    try {
      await request.server.redis.set(`otp:${cleanEmail}`, generatedOtp, 'EX', 600);
      await request.server.redis.del(`otp:attempts:${cleanEmail}`);
    } catch (err: any) {
      console.error('[Redis OTP Cache Error]', err?.message);
      return reply.status(503).send(errorResponse('OTP_SERVICE_UNAVAILABLE', 'OTP verification service is temporarily unavailable', 503));
    }

    // Dispatch email asynchronously
    void sendOTPEmail({ toEmail: cleanEmail, otpCode: generatedOtp }).catch((err) => {
      console.warn('[OTP Dispatch Warning]', err?.message);
    });

    return successResponse({ email: cleanEmail, sent: true }, 'OTP verification code sent to your email');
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

      // Single-use OTP: delete immediately upon verification
      await request.server.redis.del(otpKey, attemptsKey);
    } catch (err: any) {
      console.error('[Redis Verification Error]', err?.message);
      return reply.status(503).send(errorResponse('OTP_SERVICE_UNAVAILABLE', 'OTP verification service is temporarily unavailable', 503));
    }

    const privyUserId = `privy_usr_email_${cleanEmail.replace(/[^a-zA-Z0-9]/g, '_')}`;

    let user = await this.ledgerService.findOrFetchUserByIdentifier(privyUserId, cleanEmail);
    let userId = user ? user.id : `usr_${Date.now()}`;

    if (!user) {
      user = this.ledgerService.registerUser(userId, undefined, cleanEmail, privyUserId);
      await this.ledgerService.syncUserToDb(user, true);
      if (referralCode) void attributeReferral(referralCode, user.id);
    }

    if (user.status === 'SUSPENDED') {
      return reply.status(403).send(errorResponse('ACCOUNT_SUSPENDED', 'This account has been suspended', 403));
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
      console.warn(`[Auth] Privy auth rejected: missing_raw_token (hasBodyToken=${Boolean(privyToken)}, hasBearer=${Boolean(bearerToken)})`);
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

    // Use async DB-backed lookup using ONLY cryptographically verified Privy identity
    let user = await this.ledgerService.findOrFetchUserByIdentifier(verifiedPrivyUserId, verifiedEmail, verifiedPhone);
    let userId = user ? user.id : `usr_${Date.now()}`;

    if (!user) {
      user = this.ledgerService.registerUser(userId, verifiedPhone, verifiedEmail, verifiedPrivyUserId);
      await this.ledgerService.syncUserToDb(user, true);
      if (referralCode) void attributeReferral(referralCode, user.id);
    }

    if (user.status === 'SUSPENDED') {
      return reply.status(403).send(errorResponse('ACCOUNT_SUSPENDED', 'This account has been suspended', 403));
    }

    // Ensure wallets are generated once per user and reused on re-login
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

    let decoded: { userId: string; email?: string; phoneNumber?: string };
    try {
      decoded = request.server.jwt.verify<{ userId: string; email?: string; phoneNumber?: string }>(refreshToken);
    } catch {
      return reply.status(401).send(errorResponse('INVALID_REFRESH_TOKEN', 'Invalid or expired refresh token'));
    }

    const dbUser = await prisma.user.findUnique({
      where: { id: decoded.userId },
      select: { id: true, email: true, phoneNumber: true, role: true, status: true }
    });
    if (!dbUser) {
      return reply.status(401).send(errorResponse('USER_NOT_FOUND', 'Account no longer exists. Please sign in again.', 401));
    }
    if (dbUser.status === 'SUSPENDED') {
      return reply.status(403).send(errorResponse('ACCOUNT_SUSPENDED', 'This account has been suspended', 403));
    }

    const newAccessToken = signAccessToken(request.server, {
      userId: dbUser.id,
      email: dbUser.email || undefined,
      phoneNumber: dbUser.phoneNumber || undefined,
      role: dbUser.role || 'USER'
    });
    return successResponse({ accessToken: newAccessToken }, 'Token refreshed successfully');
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
      const userId = `usr_${Date.now()}`;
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
    const { pin } = request.body as { pin: string };
    const userId = authUser?.userId;
    if (!pin || pin.length < 4) {
      return reply.status(400).send(errorResponse('INVALID_PIN', 'PIN must be at least 4 digits'));
    }
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    this.ledgerService.setUserPin(userId, pin);
    return successResponse(null, 'Transaction PIN set successfully');
  };

  public verifyPin = async (request: FastifyRequest, reply: FastifyReply) => {
    const authUser = getAuthenticatedUser(request);
    const { pin } = request.body as { pin: string };
    const userId = authUser?.userId;
    if (!userId) {
      return reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    }
    const user = this.ledgerService.getUser(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found'));
    }
    const isValid = verifyPin(pin, user.pinHash);
    if (!isValid) {
      return reply.status(401).send(errorResponse('INVALID_PIN', 'Incorrect PIN'));
    }
    return successResponse({ verified: true }, 'PIN verified successfully');
  };

  public getUserProfile = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    const user = this.ledgerService.getUser(userId);
    if (!user) {
      return reply.status(404).send(errorResponse('USER_NOT_FOUND', 'User not found'));
    }
    const balance = await this.ledgerService.getBalanceAsync(userId);
    const virtualAccounts = await this.ledgerService.getUserVirtualAccountsAsync(userId);

    // Always reuse stored wallets — never regenerate for an existing user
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

    const updatedUser = this.ledgerService.updateUserProfile(userId, { fullName, firstName, lastName, username, dob, avatarUrl, profileCompleted });
    return successResponse({ user: toPublicUser(updatedUser) }, 'User profile updated successfully');
  };

  public deleteAccount = async (request: FastifyRequest, reply: FastifyReply) => {
    const { userId } = request.params as { userId: string };
    if (!userId) {
      return reply.status(400).send(errorResponse('INVALID_USER_ID', 'User ID is required', 400));
    }

    const balanceUSDC = await this.ledgerService.getBalanceAsync(userId);
    if (balanceUSDC > 0.01) {
      return reply.status(400).send(
        errorResponse(
          'NON_ZERO_BALANCE',
          `You still have $${balanceUSDC.toFixed(2)} USDC in your wallet. Please withdraw your funds before deleting your account.`,
          400
        )
      );
    }

    try {
      await this.ledgerService.deleteUser(userId);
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
    const targetUserId = userId || 'usr_1788867509637';
    const pushToken = this.ledgerService.getUserPushToken(targetUserId);
    if (!pushToken) {
      return reply.status(400).send(errorResponse('NO_PUSH_TOKEN', 'No push token registered for user'));
    }
    const result = await sendPushNotification(pushToken, 'DEPOSIT_RECEIVED', {
      amountUSDC: 10,
      title: title || 'Test Push Notification 🚀',
      body: body || 'Push notifications are fully working on Kudi!'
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
    // Require a dedicated SETUP_ADMIN_TOKEN — never fall back to ADMIN_API_KEY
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

    const passwordHash = hashPassword(password);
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
            id: 'usr_admin_' + Date.now(),
            email: cleanEmail,
            fullName: body.fullName || cleanEmail.split('@')[0],
            passwordHash,
            role: 'ADMIN',
            status: 'ACTIVE',
            kycStatus: 'VERIFIED',
            kycTier: 'TIER_2'
          }
        });

    this.ledgerService.syncFromDatabase().catch(() => {});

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

    // First check in-memory cache
    let user = this.ledgerService.findUserByPrivyOrEmail(undefined, cleanEmail, cleanPhone);

    // If not in cache, check Neon DB
    if (!user) {
      try {
        const dbUser = await prisma.user.findFirst({
          where: {
            OR: [
              ...(cleanEmail ? [{ email: cleanEmail }] : []),
              ...(cleanPhone ? [{ phoneNumber: cleanPhone }] : [])
            ]
          }
        });
        if (dbUser) {
          user = {
            id: dbUser.id,
            email: dbUser.email || undefined,
            phoneNumber: dbUser.phoneNumber || undefined,
            fullName: dbUser.fullName || undefined,
            role: dbUser.role || 'USER',
            passwordHash: dbUser.passwordHash || undefined,
            status: dbUser.status || 'ACTIVE',
            kycStatus: dbUser.kycStatus as any,
            kycTier: dbUser.kycTier as any,
            wallets: []
          };
          this.ledgerService.syncFromDatabase().catch(() => {});
        }
      } catch (err: any) {
        console.warn('[AuthController] DB user lookup warning:', err?.message || err);
      }
    }

    // Strictly require an existing user with a valid stored password hash.
    // Never auto-provision or auto-promote admins on login, and never accept hardcoded passwords.
    if (!user || !user.passwordHash || !verifyPassword(password, user.passwordHash)) {
      return reply.status(401).send(errorResponse('INVALID_CREDENTIALS', 'Invalid email or password', 401));
    }

    if (user.status === 'SUSPENDED') {
      return reply.status(403).send(errorResponse('ACCOUNT_SUSPENDED', 'This account has been suspended', 403));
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


