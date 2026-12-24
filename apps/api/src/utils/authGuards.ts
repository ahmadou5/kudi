import crypto from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { apiConfig } from '@kudi/config';
import { prisma } from '@kudi/database';
import { errorResponse } from './response';
import { isTokenRevoked, type JwtTokenType } from './jwt';

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export interface AuthenticatedUser {
  userId: string;
  email?: string;
  phoneNumber?: string;
  role?: string;
  type?: JwtTokenType;
  jti?: string;
  exp?: number;
}

const RESTRICTED_STATUSES = new Set(['SUSPENDED', 'FROZEN']);

export function getAuthenticatedUser(request: FastifyRequest): AuthenticatedUser | undefined {
  const user = request.user as Partial<AuthenticatedUser> | undefined;
  if (!user?.userId) return undefined;
  return user as AuthenticatedUser;
}

export async function requireAuth(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  try {
    await request.jwtVerify();
  } catch {
    void reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    return;
  }

  const authUser = getAuthenticatedUser(request);
  if (!authUser?.userId) {
    void reply.status(401).send(errorResponse('UNAUTHORIZED', 'Authentication is required', 401));
    return;
  }

  // Reject refresh tokens on Bearer access endpoints
  if (authUser.type === 'refresh') {
    void reply.status(401).send(errorResponse('INVALID_TOKEN_TYPE', 'Refresh tokens cannot be used as access tokens', 401));
    return;
  }

  // Reject revoked tokens
  if (authUser.jti && (await isTokenRevoked(request.server, authUser.jti))) {
    void reply.status(401).send(errorResponse('TOKEN_REVOKED', 'Session has been logged out. Please sign in again.', 401));
    return;
  }

  // Fail closed on DB errors so suspended/frozen/deleted accounts can never bypass checks
  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: authUser.userId },
      select: { id: true, status: true }
    });
    if (!dbUser || dbUser.status === 'DELETED') {
      void reply.status(401).send(errorResponse('USER_NOT_FOUND', 'Account no longer exists. Please sign in again.', 401));
      return;
    }
    const status = String(dbUser.status || 'ACTIVE').toUpperCase();
    if (RESTRICTED_STATUSES.has(status)) {
      const code = status === 'FROZEN' ? 'ACCOUNT_FROZEN' : 'ACCOUNT_SUSPENDED';
      const msg =
        status === 'FROZEN'
          ? 'This account has been temporarily frozen. Contact support for assistance.'
          : 'This account has been suspended';
      void reply.status(403).send(errorResponse(code, msg, 403));
      return;
    }
  } catch (err: any) {
    console.error('[authGuards] Fail-closed: DB user verification failed:', err?.message || err);
    void reply.status(503).send(
      errorResponse('AUTH_SERVICE_UNAVAILABLE', 'Authentication verification temporarily unavailable. Please try again.', 503)
    );
    return;
  }
}

export function requireSelfParam(paramName = 'userId') {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    await requireAuth(request, reply);
    if (reply.sent) return;

    const authUser = getAuthenticatedUser(request);
    const params = (request.params || {}) as Record<string, string | undefined>;
    const requestedUserId = params[paramName];

    if (!authUser || !requestedUserId || authUser.userId !== requestedUserId) {
      void reply.status(403).send(errorResponse('FORBIDDEN', 'You can only access your own account', 403));
    }
  };
}

export async function requireAdmin(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  const adminKey = request.headers['x-admin-key'];
  const configuredKey = apiConfig.ADMIN_API_KEY;

  if (configuredKey && typeof adminKey === 'string' && timingSafeStringEqual(adminKey, configuredKey)) {
    return;
  }

  try {
    await request.jwtVerify();
    const authUser = getAuthenticatedUser(request);
    if (authUser?.type === 'refresh') {
      void reply.status(403).send(errorResponse('ADMIN_REQUIRED', 'Admin authorization is required', 403));
      return;
    }
    if (authUser?.jti && (await isTokenRevoked(request.server, authUser.jti))) {
      void reply.status(401).send(errorResponse('TOKEN_REVOKED', 'Session has been logged out', 401));
      return;
    }
    if (authUser?.userId && authUser?.role?.toUpperCase() === 'ADMIN') {
      const dbUser = await prisma.user.findUnique({
        where: { id: authUser.userId },
        select: { id: true, role: true, status: true }
      });
      const status = String(dbUser?.status || '').toUpperCase();
      if (
        dbUser &&
        !RESTRICTED_STATUSES.has(status) &&
        status !== 'DELETED' &&
        dbUser.role.toUpperCase() === 'ADMIN'
      ) {
        return;
      }
    }
  } catch {
    // Fall through to forbidden response below.
  }

  void reply.status(403).send(errorResponse('ADMIN_REQUIRED', 'Admin authorization is required', 403));
}
