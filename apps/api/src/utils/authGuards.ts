import crypto from 'crypto';
import { FastifyReply, FastifyRequest } from 'fastify';
import { apiConfig } from '@kudi/config';
import { prisma } from '@kudi/database';
import { errorResponse } from './response';

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

interface AuthenticatedUser {
  userId: string;
  email?: string;
  phoneNumber?: string;
  role?: string;
}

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

  try {
    const dbUser = await prisma.user.findUnique({
      where: { id: authUser.userId },
      select: { id: true, status: true }
    });
    if (!dbUser) {
      void reply.status(401).send(errorResponse('USER_NOT_FOUND', 'Account no longer exists. Please sign in again.', 401));
      return;
    }
    if (dbUser.status === 'SUSPENDED') {
      void reply.status(403).send(errorResponse('ACCOUNT_SUSPENDED', 'This account has been suspended', 403));
      return;
    }
  } catch (err: any) {
    console.warn('[authGuards] User existence check failed:', err?.message || err);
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
    if (authUser?.userId && authUser?.role?.toUpperCase() === 'ADMIN') {
      const dbUser = await prisma.user.findUnique({
        where: { id: authUser.userId },
        select: { id: true, role: true, status: true }
      });
      if (dbUser && dbUser.status !== 'SUSPENDED' && dbUser.role.toUpperCase() === 'ADMIN') {
        return;
      }
    }
  } catch {
    // Fall through to the forbidden response below.
  }

  void reply.status(403).send(errorResponse('ADMIN_REQUIRED', 'Admin authorization is required', 403));
}
