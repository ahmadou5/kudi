import { pbkdf2, pbkdf2Sync, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2);

const HASH_PREFIX = 'pbkdf2_sha256';
const ITERATIONS = 120_000;
const KEY_LENGTH = 32;
const DIGEST = 'sha256';

function parseHashParts(hash?: string): { iterations: number; salt: string; expected: Buffer } | null {
  if (!hash || !hash.startsWith(`${HASH_PREFIX}$`)) return null;
  const parts = hash.split('$');
  if (parts.length !== 4) return null;
  const [, iterationsRaw, salt, expectedHex] = parts;
  const iterations = Number(iterationsRaw);
  if (!Number.isInteger(iterations) || iterations <= 0 || !salt || !expectedHex) return null;
  if (!/^[0-9a-fA-F]+$/.test(expectedHex) || expectedHex.length % 2 !== 0) return null;
  const expected = Buffer.from(expectedHex, 'hex');
  if (expected.length !== KEY_LENGTH) return null;
  return { iterations, salt, expected };
}

/**
 * Non-blocking async PBKDF2 PIN hash — preferred in Fastify request handlers
 * so the event loop is never stalled.
 */
export async function hashPinAsync(pin: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = await pbkdf2Async(pin, salt, ITERATIONS, KEY_LENGTH, DIGEST);
  return `${HASH_PREFIX}$${ITERATIONS}$${salt}$${derived.toString('hex')}`;
}

/**
 * Non-blocking async PBKDF2 PIN verification.
 * Strictly requires salted pbkdf2_sha256 format — no plaintext or legacy bypass.
 */
export async function verifyPinAsync(pin: string, hash?: string): Promise<boolean> {
  if (!pin || !hash) return false;
  const parsed = parseHashParts(hash);
  if (!parsed) return false;
  const actual = await pbkdf2Async(pin, parsed.salt, parsed.iterations, KEY_LENGTH, DIGEST);
  return actual.length === parsed.expected.length && timingSafeEqual(parsed.expected, actual);
}

/**
 * Synchronous PBKDF2 PIN hash (kept for backwards compatibility where sync calls are required).
 */
export function hashPin(pin: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = pbkdf2Sync(pin, salt, ITERATIONS, KEY_LENGTH, DIGEST).toString('hex');
  return `${HASH_PREFIX}$${ITERATIONS}$${salt}$${hash}`;
}

/**
 * Synchronous PBKDF2 PIN verification.
 * Strictly requires salted pbkdf2_sha256 format — legacy `hashed_${pin}` bypass removed.
 */
export function verifyPin(pin: string, hash?: string): boolean {
  if (!pin || !hash) return false;
  const parsed = parseHashParts(hash);
  if (!parsed) return false;
  const actual = pbkdf2Sync(pin, parsed.salt, parsed.iterations, KEY_LENGTH, DIGEST);
  return actual.length === parsed.expected.length && timingSafeEqual(parsed.expected, actual);
}

export async function hashPasswordAsync(password: string): Promise<string> {
  return hashPinAsync(password);
}

export async function verifyPasswordAsync(password: string, hash?: string): Promise<boolean> {
  return verifyPinAsync(password, hash);
}

export function hashPassword(password: string): string {
  return hashPin(password);
}

/**
 * Synchronous password verification.
 * Plaintext fallback permanently removed — only salted pbkdf2 hashes are accepted.
 */
export function verifyPassword(password: string, hash?: string): boolean {
  return verifyPin(password, hash);
}

export function generateReference(prefix = 'KUDI_SPEND'): string {
  return `${prefix}_${Date.now()}_${randomBytes(4).toString('hex')}`;
}
