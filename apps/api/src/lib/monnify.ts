import { apiConfig } from '@kudi/config';
import { isRealCredential } from './placeholders';

type MonnifyEnvelope<T> = {
  requestSuccessful?: boolean;
  responseMessage?: string;
  responseCode?: string;
  responseBody?: T;
};

export type MonnifyReservedAccount = {
  accountReference: string;
  accountName: string;
  accountNumber: string;
  bankName: string;
  bankCode: string;
};

const MONNIFY_TIMEOUT_MS = 15_000;
const MONNIFY_LIVE_URL = 'https://api.monnify.com';
const MONNIFY_SANDBOX_URL = 'https://sandbox.monnify.com';

let cachedToken: { token: string; expiresAt: number } | null = null;

function resolveMonnifyBaseUrl(): string {
  const configured = (process.env.MONNIFY_BASE_URL || '').trim();
  if (configured) {
    return configured.replace(/\/$/, '');
  }
  return process.env.NODE_ENV === 'production' ? MONNIFY_LIVE_URL : MONNIFY_SANDBOX_URL;
}

export function isMonnifyConfigured(): boolean {
  const apiKey = process.env.MONNIFY_API_KEY;
  const secretKey = process.env.MONNIFY_SECRET_KEY;
  const contractCode = process.env.MONNIFY_CONTRACT_CODE;
  return isRealCredential(apiKey) && isRealCredential(secretKey) && isRealCredential(contractCode);
}

async function getMonnifyAccessToken(): Promise<string> {
  const apiKey = (process.env.MONNIFY_API_KEY || '').trim();
  const secretKey = (process.env.MONNIFY_SECRET_KEY || '').trim();

  if (!isRealCredential(apiKey) || !isRealCredential(secretKey)) {
    throw new Error('[Monnify API] MONNIFY_API_KEY / MONNIFY_SECRET_KEY are not configured');
  }

  if (cachedToken && Date.now() < cachedToken.expiresAt) {
    return cachedToken.token;
  }

  const baseUrl = resolveMonnifyBaseUrl();
  const authHeader = `Basic ${Buffer.from(`${apiKey}:${secretKey}`).toString('base64')}`;

  const res = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      Authorization: authHeader,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    signal: AbortSignal.timeout(MONNIFY_TIMEOUT_MS),
  });

  const data = (await res.json().catch(() => ({}))) as MonnifyEnvelope<{
    accessToken?: string;
    expiresIn?: number;
  }>;

  const accessToken = data.responseBody?.accessToken;
  if (!res.ok || data.requestSuccessful === false || !accessToken) {
    throw new Error(
      `[Monnify API] Auth failed: ${data.responseMessage || res.statusText || `HTTP ${res.status}`}`
    );
  }

  const expiresInSec = Number(data.responseBody?.expiresIn || 0);
  if (Number.isFinite(expiresInSec) && expiresInSec > 60) {
    cachedToken = {
      token: accessToken,
      expiresAt: Date.now() + (expiresInSec - 60) * 1000,
    };
  }

  return accessToken;
}

export async function createMonnifyReservedAccount(
  accountReference: string,
  accountName: string,
  customerEmail: string,
  bvn?: string,
  nin?: string
): Promise<MonnifyReservedAccount> {
  const contractCode = (apiConfig.MONNIFY_CONTRACT_CODE || process.env.MONNIFY_CONTRACT_CODE || '').trim();
  if (!isMonnifyConfigured() || !isRealCredential(contractCode)) {
    throw new Error(
      '[Monnify API] MONNIFY credentials/contract code are not configured — cannot issue virtual accounts'
    );
  }

  const token = await getMonnifyAccessToken();
  const baseUrl = resolveMonnifyBaseUrl();

  const body: Record<string, unknown> = {
    accountReference,
    accountName,
    currencyCode: 'NGN',
    contractCode,
    customerEmail,
    customerName: accountName,
    getAllAvailableBanks: true,
  };
  if (bvn) body.bvn = bvn;
  if (nin) body.nin = nin;

  const res = await fetch(`${baseUrl}/api/v2/bank-transfer/reserved-accounts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(MONNIFY_TIMEOUT_MS),
  });

  const data = (await res.json().catch(() => ({}))) as MonnifyEnvelope<{
    accountReference?: string;
    accountName?: string;
    accounts?: Array<{ accountNumber: string; bankName: string; bankCode: string }>;
  }>;

  if (!res.ok || data.requestSuccessful === false) {
    throw new Error(
      `[Monnify API] Reserved account creation failed: ${data.responseMessage || res.statusText || `HTTP ${res.status}`}`
    );
  }

  const firstAcc = data.responseBody?.accounts?.[0];
  if (!firstAcc?.accountNumber) {
    throw new Error('[Monnify API] Monnify returned no reserved account');
  }

  return {
    accountReference,
    accountName: data.responseBody?.accountName || accountName,
    accountNumber: firstAcc.accountNumber,
    bankName: firstAcc.bankName,
    bankCode: firstAcc.bankCode,
  };
}
