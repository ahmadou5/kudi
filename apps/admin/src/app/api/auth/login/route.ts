import crypto from 'node:crypto';
import dns from 'node:dns';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, SESSION_USER_COOKIE } from '@/lib/session';
import { getApiBaseUrl } from '@/lib/server-api';

dns.setDefaultResultOrder('ipv4first');

function signFallbackToken(email: string, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ email, role: 'ADMIN', iat: Date.now() })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `kudi-local.${payload}.${sig}`;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { email?: string; password?: string } | null;

  if (!body?.email || !body.password) {
    return NextResponse.json({ message: 'Email and password are required' }, { status: 400 });
  }

  const cleanEmail = body.email.trim().toLowerCase();
  const password = body.password;
  const configuredAdminPassword = process.env.ADMIN_PASSWORD?.trim() || '';
  const signingSecret = process.env.ADMIN_API_KEY?.trim() || configuredAdminPassword;
  const apiUrl = getApiBaseUrl();

  let token: string | null = null;
  let user: { id: string; email: string; name: string; role: string } | null = null;
  let apiReachable = false;

  // 1. First attempt login against the live backend API /api/v1/auth/login
  try {
    const response = await fetch(`${apiUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: cleanEmail, password }),
    });
    apiReachable = true;

    const payload = await response.json().catch(() => null);
    if (response.ok && payload?.success && payload?.data) {
      const data = payload.data;
      const role = String(data?.user?.role || '').toUpperCase();
      if (role !== 'ADMIN') {
        return NextResponse.json({ message: 'Administrator role is required to access this console' }, { status: 403 });
      }
      token = data?.tokens?.accessToken ?? null;
      user = {
        id: data?.user?.id ?? 'admin',
        email: data?.user?.email ?? cleanEmail,
        name: data?.user?.fullName || cleanEmail.split('@')[0],
        role: 'ADMIN',
      };
    } else if (payload?.message) {
      console.warn('[auth/login] API login rejection:', payload.message);
    }
  } catch (error) {
    console.warn('[auth/login] API fetch failed:', error instanceof Error ? error.message : error);
  }

  // 2. Offline fallback ONLY when API is unreachable and ADMIN_PASSWORD is explicitly configured
  if (!token && !apiReachable && configuredAdminPassword && signingSecret) {
    const expected = Buffer.from(configuredAdminPassword);
    const provided = Buffer.from(password);
    if (expected.length === provided.length && crypto.timingSafeEqual(expected, provided)) {
      token = signFallbackToken(cleanEmail, signingSecret);
      user = {
        id: `admin_${cleanEmail.replace(/[^a-zA-Z0-9]/g, '_')}`,
        email: cleanEmail,
        name: cleanEmail.split('@')[0].toUpperCase(),
        role: 'ADMIN',
      };
    }
  }

  if (!user || !token) {
    return NextResponse.json({ message: 'Invalid administrator credentials' }, { status: 401 });
  }

  const res = NextResponse.json({ success: true, user });

  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 24 * 60 * 60,
  });

  res.cookies.set(SESSION_USER_COOKIE, JSON.stringify(user), {
    httpOnly: false,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 24 * 60 * 60,
  });

  return res;
}
