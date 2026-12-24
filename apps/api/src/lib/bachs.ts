import axios, { AxiosError } from 'axios';
import { apiConfig } from '@kudi/config';
import { isRealCredential } from './placeholders';

type BachsVirtualAccount = {
  accountNumber: string;
  accountName: string;
  bankName: string;
  bankCode: string;
  provider: 'BACHS';
  bachsAccountId: string;
  status: string;
};

type BachsErrorBody = {
  detail?: string;
  error_code?: string;
  message?: string;
};

function getBachsClient() {
  return axios.create({
    baseURL: apiConfig.BACHS_BASE_URL,
    timeout: 20000,
    headers: { 'Content-Type': 'application/json' }
  });
}

function bachsError(error: unknown, fallback: string): Error {
  if (error instanceof AxiosError) {
    const body = error.response?.data as BachsErrorBody | undefined;
    const detail = body?.detail || body?.message || error.message;
    const code = body?.error_code ? ` (${body.error_code})` : '';
    return new Error(`[Bachs API] ${detail}${code}`);
  }
  return new Error(`[Bachs API] ${fallback}`);
}

export function isBachsConfigured(): boolean {
  return isRealCredential(apiConfig.BACHS_SECRET_KEY);
}

function authHeaders(accountId?: string): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiConfig.BACHS_SECRET_KEY}`
  };
  if (accountId) headers['X-Account-Id'] = accountId;
  return headers;
}

export class BachsCapabilityPendingError extends Error {
  readonly code = 'BACHS_CAPABILITY_PENDING';
  readonly bachsAccountId: string;

  constructor(bachsAccountId: string, message = 'Your Naira virtual account is still activating with our banking partner. It will be ready shortly.') {
    super(message);
    this.name = 'BachsCapabilityPendingError';
    this.bachsAccountId = bachsAccountId;
  }
}

function isCapabilityPendingError(err: unknown): boolean {
  if (!(err instanceof AxiosError)) return false;
  const status = err.response?.status;
  const body = err.response?.data as BachsErrorBody | undefined;
  const detail = `${body?.detail || ''} ${body?.message || ''} ${body?.error_code || ''}`.toLowerCase();
  return (
    status === 403 &&
    (detail.includes('cannot create a virtual account yet') ||
      detail.includes('forbidden') ||
      detail.includes('capability'))
  );
}

/**
 * Creates (or reuses) a Bachs connected account for the user, then provisions
 * a fixed NGN virtual account number for it.
 *
 * Uses `configuration.recipient` (not `merchant`) so Bachs auto-activates the
 * `virtual_accounts` capability once BVN verification clears instead of
 * queuing for manual merchant review.
 */
export async function createBachsVirtualAccount(params: {
  userId: string;
  fullName: string;
  email: string;
  firstName?: string;
  lastName?: string;
  bvn?: string;
  dob?: string;
  phone?: string;
}): Promise<BachsVirtualAccount> {
  if (!isBachsConfigured()) {
    throw new Error('[Bachs API] BACHS_SECRET_KEY is not configured');
  }

  const nameParts = params.fullName.trim().split(/\s+/).filter(Boolean);
  const firstName = params.firstName || nameParts[0] || 'Kudi';
  const lastName = params.lastName || nameParts.slice(1).join(' ') || 'User';

  // 1. Connected recipient account per user (auto-activates virtual_accounts once BVN clears)
  const bachs = getBachsClient();
  let accountId: string;
  try {
    const accountRes = await bachs.post(
      '/v1/accounts',
      {
        contact_email: params.email,
        display_name: params.fullName,
        first_name: firstName,
        last_name: lastName,
        country: 'NG',
        entity_type: 'individual',
        configuration: {
          recipient: {
            capabilities: {
              virtual_accounts: { requested: true }
            }
          }
        },
        responsibilities: {
          fees: { collector: 'bachs' }
        }
      },
      { headers: authHeaders() }
    );
    accountId = accountRes.data?.id;
    if (!accountId) throw new Error('Bachs account creation returned no account id');
  } catch (err) {
    throw bachsError(err, 'Failed to create connected account');
  }

  if (params.bvn) {
    try {
      await bachs.post(
        `/v1/accounts/${accountId}/persons`,
        {
          first_name: firstName,
          last_name: lastName,
          dob: params.dob,
          phone: params.phone,
          email: params.email,
          id_number: params.bvn,
          relationship: { representative: true }
        },
        { headers: authHeaders() }
      );
    } catch (err) {
      throw bachsError(err, 'Failed to add Bachs account representative');
    }
  }

  // 2. Fixed NGN virtual account for that connected account (retry briefly while BVN capability activates)
  const retryDelaysMs = [0, 1500, 3000];
  let lastErr: unknown;

  for (const delay of retryDelaysMs) {
    if (delay > 0) {
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
    try {
      const vaRes = await bachs.post(
        '/v1/virtual-accounts',
        { currency: 'NGN' },
        { headers: authHeaders(accountId) }
      );
      const data = vaRes.data as {
        id?: string;
        account_number?: string;
        account_name?: string | null;
        bank_name?: string | null;
        bank_code?: string | null;
        status?: string;
      };
      if (!data?.account_number) {
        throw new Error('Bachs virtual account creation returned no account number');
      }
      return {
        accountNumber: data.account_number,
        accountName: data.account_name || params.fullName,
        bankName: data.bank_name || 'Bachs Bank',
        bankCode: data.bank_code || '000',
        provider: 'BACHS',
        bachsAccountId: accountId,
        status: data.status || 'active'
      };
    } catch (err) {
      lastErr = err;
      if (!isCapabilityPendingError(err)) {
        throw bachsError(err, 'Failed to create virtual account');
      }
    }
  }

  if (isCapabilityPendingError(lastErr)) {
    throw new BachsCapabilityPendingError(accountId);
  }
  throw bachsError(lastErr, 'Failed to create virtual account');
}
