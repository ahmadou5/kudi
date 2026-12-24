import crypto from 'node:crypto';
import type { FastifyInstance } from 'fastify';

export type JwtTokenType = 'access' | 'refresh';

export interface TokenPayload {
  userId: string;
  email?: string;
  phoneNumber?: string;
  role?: string;
  type?: JwtTokenType;
  jti?: string;
}

const ACCESS_TTL_SECONDS = 24 * 60 * 60; // 24h
const REFRESH_TTL_SECONDS = 30 * 24 * 60 * 60; // 30d

// In-memory fallback revocation set (jti -> expiresAtMs) when Redis is unavailable
const memoryRevokedJtis = new Map<string, number>();

function pruneMemoryRevocations(): void {
  const now = Date.now();
  if (memoryRevokedJtis.size < 1000) return;
  for (const [key, expiresAt] of memoryRevokedJtis.entries()) {
    if (expiresAt <= now) memoryRevokedJtis.delete(key);
  }
}

export function signAccessToken(server: FastifyInstance, payload: TokenPayload): string {
  const jti = payload.jti || crypto.randomUUID();
  return server.jwt.sign(
    {
      ...payload,
      type: 'access' as const,
      jti,
    },
    { expiresIn: '24h' }
  );
}

export function signRefreshToken(server: FastifyInstance, payload: TokenPayload): string {
  const jti = payload.jti || crypto.randomUUID();
  return server.jwt.sign(
    {
      ...payload,
      type: 'refresh' as const,
      jti,
    },
    { expiresIn: '30d' }
  );
}

export async function revokeTokenJti(
  server: Pick<FastifyInstance, 'redis'> | undefined,
  jti: string | undefined,
  ttlSeconds: number = ACCESS_TTL_SECONDS
): Promise<void> {
  if (!jti) return;
  const safeTtl = Math.max(60, Math.min(Math.floor(ttlSeconds), REFRESH_TTL_SECONDS));
  const redis = server?.redis;
  if (redis) {
    try {
      await redis.set(`revoked:jti:${jti}`, '1', 'EX', safeTtl);
      return;
    } catch {
      // Fall through to memory store
    }
  }
  pruneMemoryRevocations();
  memoryRevokedJtis.set(jti, Date.now() + safeTtl * 1000);
}

export async function isTokenRevoked(
  server: Pick<FastifyInstance, 'redis'> | undefined,
  jti: string | undefined
): Promise<boolean> {
  if (!jti) return false;
  const redis = server?.redis;
  if (redis) {
    try {
      const hit = await redis.get(`revoked:jti:${jti}`);
      if (hit) return true;
    } catch {
      // Also check memory fallback
    }
  }
  const expiresAt = memoryRevokedJtis.get(jti);
  if (!expiresAt) return false;
  if (expiresAt <= Date.now()) {
    memoryRevokedJtis.delete(jti);
    return false;
  }
  return true;
}

export function clearMemoryRevocations(): void {
  memoryRevokedJtis.clear();
}
