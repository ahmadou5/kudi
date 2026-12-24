import type { FastifyInstance } from 'fastify';

const MAX_PIN_FAILURES = 5;
const LOCKOUT_SECONDS = 15 * 60; // 15 minutes

interface MemoryPinState {
  attempts: number;
  lockedUntilMs: number;
  expiresAtMs: number;
}

const memoryPinTracker = new Map<string, MemoryPinState>();

function pruneTracker(): void {
  if (memoryPinTracker.size < 1000) return;
  const now = Date.now();
  for (const [k, v] of memoryPinTracker.entries()) {
    if (v.expiresAtMs <= now && v.lockedUntilMs <= now) {
      memoryPinTracker.delete(k);
    }
  }
}

export async function checkPinLockout(
  server: Pick<FastifyInstance, 'redis'> | undefined,
  userId: string
): Promise<{ locked: boolean; retryAfterSec?: number }> {
  const redis = server?.redis;
  const lockKey = `pin:lock:${userId}`;
  if (redis) {
    try {
      const ttl = await redis.ttl(lockKey);
      if (ttl > 0) {
        return { locked: true, retryAfterSec: ttl };
      }
      return { locked: false };
    } catch {
      // Fall through to memory tracker
    }
  }

  const state = memoryPinTracker.get(userId);
  if (state && state.lockedUntilMs > Date.now()) {
    return { locked: true, retryAfterSec: Math.ceil((state.lockedUntilMs - Date.now()) / 1000) };
  }
  return { locked: false };
}

export async function recordPinFailure(
  server: Pick<FastifyInstance, 'redis'> | undefined,
  userId: string
): Promise<{ locked: boolean; remainingAttempts: number; retryAfterSec?: number }> {
  const redis = server?.redis;
  const failKey = `pin:fail:${userId}`;
  const lockKey = `pin:lock:${userId}`;

  if (redis) {
    try {
      const attempts = await redis.incr(failKey);
      await redis.expire(failKey, LOCKOUT_SECONDS);
      if (attempts >= MAX_PIN_FAILURES) {
        await redis.set(lockKey, '1', 'EX', LOCKOUT_SECONDS);
        await redis.del(failKey);
        return { locked: true, remainingAttempts: 0, retryAfterSec: LOCKOUT_SECONDS };
      }
      return { locked: false, remainingAttempts: Math.max(0, MAX_PIN_FAILURES - attempts) };
    } catch {
      // Fall through to memory tracker
    }
  }

  pruneTracker();
  const now = Date.now();
  const existing = memoryPinTracker.get(userId);
  const attempts =
    existing && existing.expiresAtMs > now ? existing.attempts + 1 : 1;

  if (attempts >= MAX_PIN_FAILURES) {
    memoryPinTracker.set(userId, {
      attempts: 0,
      lockedUntilMs: now + LOCKOUT_SECONDS * 1000,
      expiresAtMs: now + LOCKOUT_SECONDS * 1000,
    });
    return { locked: true, remainingAttempts: 0, retryAfterSec: LOCKOUT_SECONDS };
  }

  memoryPinTracker.set(userId, {
    attempts,
    lockedUntilMs: 0,
    expiresAtMs: now + LOCKOUT_SECONDS * 1000,
  });
  return { locked: false, remainingAttempts: Math.max(0, MAX_PIN_FAILURES - attempts) };
}

export async function clearPinFailures(
  server: Pick<FastifyInstance, 'redis'> | undefined,
  userId: string
): Promise<void> {
  const redis = server?.redis;
  if (redis) {
    try {
      await redis.del(`pin:fail:${userId}`, `pin:lock:${userId}`);
    } catch {
      // ignore
    }
  }
  memoryPinTracker.delete(userId);
}
