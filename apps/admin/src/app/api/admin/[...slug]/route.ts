import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getApiBaseUrl, getApiReachabilityMessage } from '@/lib/server-api';
import { SESSION_COOKIE } from '@/lib/session';

const apiUrl = getApiBaseUrl();

function getAdminKey(): string {
  // Fail closed: no dev-key fallback. Callers already return 503 when empty.
  return process.env.ADMIN_API_KEY?.trim() || '';
}

function verifyLocalFallbackToken(token: string): boolean {
  const allowOffline =
    process.env.NODE_ENV !== 'production' ||
    process.env.ALLOW_OFFLINE_ADMIN_LOGIN === 'true';
  if (!allowOffline) return false;

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'kudi-local') return false;
  const [, payload, sig] = parts;
  // Dedicated signing secret — never fall back to ADMIN_PASSWORD.
  const secret =
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_API_KEY?.trim() ||
    '';
  if (!secret) return false;
  const expected = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const expectedBuf = Buffer.from(expected);
  const sigBuf = Buffer.from(sig);
  if (expectedBuf.length !== sigBuf.length || !crypto.timingSafeEqual(expectedBuf, sigBuf)) {
    return false;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    const maxAgeMs = 24 * 60 * 60 * 1000;
    return (
      parsed?.role === 'ADMIN' &&
      typeof parsed?.iat === 'number' &&
      Date.now() - parsed.iat < maxAgeMs
    );
  } catch {
    return false;
  }
}

function isJwtFormat(token: string): boolean {
  const parts = token.split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0) && parts[0] !== 'kudi-local';
}

function resolveSessionAuth(request: Request): { ok: true; bearer?: string; useAdminKey: boolean } | { ok: false } {
  const cookieToken = cookies().get(SESSION_COOKIE)?.value?.trim();
  const headerAuth = request.headers.get('authorization')?.trim();

  if (cookieToken) {
    if (isJwtFormat(cookieToken)) {
      // Forward the real JWT so Fastify requireAdmin verifies signature + role=ADMIN.
      return { ok: true, bearer: `Bearer ${cookieToken}`, useAdminKey: false };
    }
    if (verifyLocalFallbackToken(cookieToken)) {
      return { ok: true, useAdminKey: true };
    }
    return { ok: false };
  }

  if (headerAuth?.toLowerCase().startsWith('bearer ')) {
    const raw = headerAuth.slice(7).trim();
    if (isJwtFormat(raw)) {
      return { ok: true, bearer: `Bearer ${raw}`, useAdminKey: false };
    }
  }

  return { ok: false };
}

async function parseJson(res: Response) {
  return res.json().catch(() => ({ success: false, message: 'Invalid API response' }));
}

async function proxyRequest(
  request: Request,
  slug: string[],
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
) {
  const session = resolveSessionAuth(request);
  if (!session.ok) {
    return NextResponse.json({ success: false, message: 'Admin session is missing or invalid' }, { status: 401 });
  }

  const adminKey = getAdminKey();
  if (session.useAdminKey && !adminKey) {
    return NextResponse.json({ success: false, message: 'ADMIN_API_KEY is not configured on the admin app' }, { status: 503 });
  }

  const path = slug.join('/');
  const query = new URL(request.url).search || '';
  const headers: Record<string, string> = {};

  if (method !== 'GET' && method !== 'DELETE') {
    headers['Content-Type'] = 'application/json';
  }
  if (session.bearer) {
    headers['Authorization'] = session.bearer;
  }
  if (session.useAdminKey && adminKey) {
    headers['x-admin-key'] = adminKey;
  }

  const body =
    method === 'POST' || method === 'PUT' || method === 'PATCH'
      ? JSON.stringify(await request.json().catch(() => ({})))
      : undefined;

  try {
    const res = await fetch(`${apiUrl}/api/v1/admin/${path}${query}`, {
      method,
      headers,
      body,
      cache: 'no-store',
    });

    const contentType = res.headers.get('content-type') || '';
    if (
      contentType.includes('text/html') ||
      contentType.includes('text/csv') ||
      contentType.includes('application/octet-stream') ||
      contentType.includes('text/plain')
    ) {
      const text = await res.text();
      const responseHeaders = new Headers({
        'Content-Type': contentType,
        'X-Content-Type-Options': 'nosniff',
      });
      const disposition = res.headers.get('content-disposition');
      if (disposition) responseHeaders.set('Content-Disposition', disposition);
      return new NextResponse(text, { status: res.status, headers: responseHeaders });
    }

    return NextResponse.json(await parseJson(res), { status: res.status });
  } catch (error) {
    if (
      process.env.NODE_ENV !== 'production' &&
      process.env.NEXT_PUBLIC_ADMIN_ALLOW_DEMO_DATA === 'true'
    ) {
      return NextResponse.json({ success: true, demoFallback: true }, { status: 200 });
    }
    return NextResponse.json({ success: false, message: getApiReachabilityMessage(error) }, { status: 502 });
  }
}

export async function GET(request: Request, { params }: { params: { slug: string[] } }) {
  return proxyRequest(request, params.slug, 'GET');
}

export async function POST(request: Request, { params }: { params: { slug: string[] } }) {
  return proxyRequest(request, params.slug, 'POST');
}

export async function PUT(request: Request, { params }: { params: { slug: string[] } }) {
  return proxyRequest(request, params.slug, 'PUT');
}

export async function PATCH(request: Request, { params }: { params: { slug: string[] } }) {
  return proxyRequest(request, params.slug, 'PATCH');
}

export async function DELETE(request: Request, { params }: { params: { slug: string[] } }) {
  return proxyRequest(request, params.slug, 'DELETE');
}
