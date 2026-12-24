import { NextResponse, type NextRequest } from 'next/server';
import { SESSION_COOKIE } from './lib/session';

const PUBLIC_EXACT_PATHS = new Set([
  '/login',
  '/setup',
  '/api/auth/login',
  '/api/auth/setup',
  '/api/auth/logout',
  '/favicon.ico',
]);

const PUBLIC_PREFIX_SEGMENTS = ['/logos'];

const LOCAL_TOKEN_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_EXACT_PATHS.has(pathname)) return true;
  return PUBLIC_PREFIX_SEGMENTS.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const base64 = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = base64.length % 4;
  if (pad === 1) return null;
  const padded = pad ? base64 + '='.repeat(4 - pad) : base64;
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

function decodeBase64UrlJson(input: string): Record<string, unknown> | null {
  const bytes = base64UrlToBytes(input);
  if (!bytes) return null;
  try {
    const decoded = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(decoded);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function verifyLocalFallbackToken(token: string): Promise<boolean> {
  const allowOffline =
    process.env.NODE_ENV !== 'production' ||
    process.env.ALLOW_OFFLINE_ADMIN_LOGIN === 'true';
  if (!allowOffline) return false;

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'kudi-local') return false;
  const [, payloadPart, sigPart] = parts;

  // Require dedicated signing secret — never fall back to ADMIN_PASSWORD.
  const secret =
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_API_KEY?.trim() ||
    '';
  if (!secret) return false;

  const sigBytes = base64UrlToBytes(sigPart);
  if (!sigBytes || sigBytes.length === 0) return false;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    const validSig = await crypto.subtle.verify(
      'HMAC',
      key,
      sigBytes as BufferSource,
      encoder.encode(payloadPart)
    );
    if (!validSig) return false;
  } catch {
    return false;
  }

  const payload = decodeBase64UrlJson(payloadPart);
  if (!payload) return false;

  const role = String(payload.role || '').toUpperCase();
  const iat = payload.iat;
  if (role !== 'ADMIN' || typeof iat !== 'number' || !Number.isFinite(iat)) {
    return false;
  }
  const now = Date.now();
  if (iat > now + 60_000 || now - iat >= LOCAL_TOKEN_MAX_AGE_MS) {
    return false;
  }
  return true;
}

function isValidJwtSession(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [headerPart, payloadPart, sigPart] = parts;

  const header = decodeBase64UrlJson(headerPart);
  if (!header) return false;
  const alg = typeof header.alg === 'string' ? header.alg.trim() : '';
  if (!alg || alg.toLowerCase() === 'none') return false;

  const sigBytes = base64UrlToBytes(sigPart);
  if (!sigBytes || sigBytes.length < 16) return false;

  const payload = decodeBase64UrlJson(payloadPart);
  if (!payload) return false;

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.exp !== undefined) {
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) return false;
    if (payload.exp <= nowSec) return false;
  }
  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf)) return false;
    if (payload.nbf > nowSec + 60) return false;
  }
  if (payload.role !== undefined && String(payload.role).toUpperCase() !== 'ADMIN') {
    return false;
  }
  return true;
}

async function isValidSessionToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  const trimmed = token.trim();
  if (!trimmed || trimmed.length > 4096) return false;
  if (trimmed.startsWith('kudi-local.')) {
    return verifyLocalFallbackToken(trimmed);
  }
  return isValidJwtSession(trimmed);
}

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (isPublicPath(pathname)) {
    return NextResponse.next();
  }

  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const valid = await isValidSessionToken(token);

  if (!valid) {
    if (pathname === '/api/admin' || pathname.startsWith('/api/admin/')) {
      return NextResponse.json(
        { success: false, message: 'Admin authentication required' },
        { status: 401 }
      );
    }
    const loginUrl = new URL('/login', request.url);
    if (pathname.startsWith('/') && !pathname.startsWith('//')) {
      loginUrl.searchParams.set('next', pathname);
    }
    const response = NextResponse.redirect(loginUrl);
    if (token) {
      response.cookies.set(SESSION_COOKIE, '', {
        httpOnly: true,
        sameSite: 'lax',
        secure: process.env.NODE_ENV === 'production',
        path: '/',
        maxAge: 0,
      });
    }
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
