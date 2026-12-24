import {
  PaymentProvider,
  PaymentProviderId,
  BankAccountResolution,
  TransferRequest,
  TransferResponse
} from '@kudi/types';
import {
  BANK_CODE_ALTERNATES,
  NIGERIAN_BANKS,
  PROVIDER_REQUEST_TIMEOUT_MS,
  isPlaceholderAccountName,
  isRealCredential
} from './bankCodes';

const BACHS_BASE_URL_SANDBOX = 'https://sandbox-api.bachs.io';
const BACHS_BASE_URL_LIVE = 'https://api.bachs.io';
const MAX_DESTINATION_PAGES = 20;

type BachsErrorBody = {
  detail?: string;
  error_code?: string;
  message?: string;
};

type BachsPayoutDestination = {
  id: string;
  type?: string;
  currency?: string;
  bank_code?: string | null;
  account_number?: string | null;
  account_name?: string | null;
  status?: string;
  is_usable?: boolean;
};

type BachsDestinationListResponse =
  | BachsPayoutDestination[]
  | {
      items?: BachsPayoutDestination[];
      data?: BachsPayoutDestination[];
      next_cursor?: string | null;
      next?: string | null;
      has_more?: boolean;
      page?: number;
      total_pages?: number;
      total?: number;
      limit?: number;
    };

type BachsPayout = {
  id: string;
  status: string;
  amount?: string;
  currency?: string;
  reference?: string | null;
  failure_reason?: string | null;
};

const BACHS_SUCCESS_STATUSES = new Set(['paid', 'completed', 'succeeded', 'success']);
const BACHS_FAILED_STATUSES = new Set([
  'failed',
  'cancelled',
  'canceled',
  'reversed',
  'rejected',
  'returned'
]);

export function mapBachsTransferStatus(rawStatus: unknown): 'success' | 'failed' | 'pending' {
  const normalized = String(rawStatus ?? '').trim().toLowerCase();
  if (BACHS_SUCCESS_STATUSES.has(normalized)) return 'success';
  if (BACHS_FAILED_STATUSES.has(normalized)) return 'failed';
  return 'pending';
}

function isUsableBachsDestination(destination: BachsPayoutDestination | undefined): boolean {
  if (!destination?.id) return false;
  if (destination.is_usable === false) return false;
  const status = String(destination.status ?? '').trim().toLowerCase();
  if (
    status === 'rejected' ||
    status === 'disabled' ||
    status === 'revoked' ||
    status === 'deleted'
  ) {
    return false;
  }
  return true;
}

/**
 * Bachs payout rail. Docs: https://docs.bachs.io
 *
 * Payout flow: ensure a registered payout destination (bank_account, NGN),
 * then POST /v1/payouts naming it. Amounts are decimal strings ("5000.00").
 * Payouts settle asynchronously — confirm via payout.paid/payout.failed
 * webhooks or GET /v1/payouts?reference=... (checkTransferStatus).
 *
 * New destinations enter pending_review before they are is_usable; usable
 * destination ids are cached so subsequent payouts reuse them cleanly.
 *
 * Base URLs: sandbox https://sandbox-api.bachs.io (sk_sandbox_),
 * production https://api.bachs.io (sk_live_) — going live is a key swap.
 */
export class BachsProvider implements PaymentProvider {
  public readonly id = PaymentProviderId.BACHS;
  public readonly name = 'Bachs';

  private secretKey: string;
  private baseUrl: string;
  /** In-process cache: `${bankCode}:${accountNumber}` → payout destination id (`pd_...`). */
  private destinationCache = new Map<string, string>();

  constructor(secretKey?: string, baseUrl?: string) {
    this.secretKey = (secretKey || '').trim();
    const defaultBaseUrl =
      process.env.NODE_ENV === 'production' ? BACHS_BASE_URL_LIVE : BACHS_BASE_URL_SANDBOX;
    this.baseUrl = (baseUrl?.trim() || defaultBaseUrl).replace(/\/$/, '');
    if (this.secretKey && isRealCredential(this.secretKey) && !this.secretKey.includes('sk_')) {
      console.warn('[BachsProvider] Secret key does not start with "sk_", check configuration');
    }
  }

  public isConfigured(): boolean {
    return isRealCredential(this.secretKey);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async request<T = any>(
    path: string,
    options: { method?: string; body?: string; extraHeaders?: Record<string, string> } = {}
  ): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error('Bachs secret key (BACHS_SECRET_KEY) is not configured.');
    }

    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.secretKey}`,
      Accept: 'application/json',
      ...options.extraHeaders
    };
    if (options.body) headers['Content-Type'] = 'application/json';

    const response = await fetch(`${this.baseUrl}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body,
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS)
    });

    let data: any = null;
    try {
      data = await response.json();
    } catch {
      // non-JSON body
    }

    if (!response.ok) {
      const body = data as BachsErrorBody | null;
      const detail = body?.detail || body?.message || response.statusText || 'Unknown error';
      const code = body?.error_code ? ` (${body.error_code})` : '';
      throw new Error(`Bachs API ${options.method || 'GET'} ${path} failed: ${detail}${code}`);
    }

    return data as T;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<BankAccountResolution> {
    const cleanAccount = String(accountNumber || '').replace(/\D/g, '');
    const cleanCode = String(bankCode || '').trim();
    const candidates = [cleanCode, ...(BANK_CODE_ALTERNATES[cleanCode] || [])];

    let lastError: Error | null = null;
    for (const candidateCode of candidates) {
      try {
        const data = await this.request<{
          resolved?: boolean;
          account_name?: string | null;
          account_number?: string | null;
          message?: string | null;
          data?: {
            account_name?: string | null;
            account_number?: string | null;
          } | null;
        }>('/v1/misc/bank-accounts/resolve', {
          method: 'POST',
          body: JSON.stringify({
            account_number: cleanAccount,
            bank_code: candidateCode,
            country: 'NG'
          })
        });

        const rawName = data?.account_name ?? data?.data?.account_name ?? '';
        const accountName = typeof rawName === 'string' ? rawName.trim() : '';
        if (data?.resolved === false || isPlaceholderAccountName(accountName)) {
          throw new Error(`Bachs account resolution failed: ${data?.message || 'account not found'}`);
        }

        return {
          accountNumber: data?.account_number || data?.data?.account_number || cleanAccount,
          bankCode: candidateCode,
          accountName,
          provider: this.id
        };
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastError || new Error('Bachs account resolution failed: account not found');
  }

  private resolveNextDestinationsPath(
    resp: BachsDestinationListResponse,
    currentPage: number,
    seenCount: number,
    pageItemCount: number
  ): string | null {
    if (Array.isArray(resp)) return null;

    if (typeof resp?.next_cursor === 'string' && resp.next_cursor.trim()) {
      return `/v1/payouts/destinations?cursor=${encodeURIComponent(resp.next_cursor.trim())}`;
    }

    if (typeof resp?.next === 'string' && resp.next.trim()) {
      const next = resp.next.trim();
      if (next.startsWith('http://') || next.startsWith('https://')) {
        try {
          const parsed = new URL(next);
          return `${parsed.pathname}${parsed.search}`;
        } catch {
          return null;
        }
      }
      if (next.startsWith('/')) return next;
      return `/v1/payouts/destinations?cursor=${encodeURIComponent(next)}`;
    }

    const nextPage = currentPage + 1;
    const limitSuffix =
      typeof resp?.limit === 'number' && resp.limit > 0 ? `&limit=${resp.limit}` : '';

    if (resp?.has_more === true && pageItemCount > 0) {
      return `/v1/payouts/destinations?page=${nextPage}${limitSuffix}`;
    }

    if (typeof resp?.total_pages === 'number' && currentPage < resp.total_pages) {
      return `/v1/payouts/destinations?page=${nextPage}${limitSuffix}`;
    }

    if (
      typeof resp?.total === 'number' &&
      seenCount < resp.total &&
      pageItemCount > 0
    ) {
      return `/v1/payouts/destinations?page=${nextPage}${limitSuffix}`;
    }

    return null;
  }

  /**
   * Find an existing usable NGN payout destination for this beneficiary across
   * paginated `/v1/payouts/destinations` pages, or register a new one.
   * Skips rejected / unusable destinations (`is_usable === false` or `status === 'rejected'`).
   */
  private async ensurePayoutDestination(request: TransferRequest): Promise<string> {
    const cacheKey = `${request.bankCode}:${request.accountNumber}`;
    const cached = this.destinationCache.get(cacheKey);
    if (cached) return cached;

    let nextPath: string | null = '/v1/payouts/destinations';
    let page = 1;
    let seenCount = 0;
    const visitedPaths = new Set<string>();

    while (nextPath && page <= MAX_DESTINATION_PAGES && !visitedPaths.has(nextPath)) {
      visitedPaths.add(nextPath);
      const list = await this.request<BachsDestinationListResponse>(nextPath);
      const items: BachsPayoutDestination[] = Array.isArray(list)
        ? list
        : (list?.items ?? list?.data ?? []);

      seenCount += items.length;

      const existing = items.find(
        (d) =>
          d?.currency === 'NGN' &&
          String(d?.account_number || '') === String(request.accountNumber) &&
          (!d?.bank_code || String(d.bank_code) === String(request.bankCode)) &&
          isUsableBachsDestination(d)
      );

      if (existing?.id) {
        this.destinationCache.set(cacheKey, existing.id);
        return existing.id;
      }

      nextPath = this.resolveNextDestinationsPath(list, page, seenCount, items.length);
      page += 1;
    }

    const created = await this.request<BachsPayoutDestination>('/v1/payouts/destinations', {
      method: 'POST',
      body: JSON.stringify({
        type: 'bank_account',
        currency: 'NGN',
        bank_code: request.bankCode,
        account_number: request.accountNumber
      })
    });
    if (!created?.id) {
      throw new Error('Bachs payout destination creation returned no destination id');
    }
    if (isUsableBachsDestination(created)) {
      this.destinationCache.set(cacheKey, created.id);
    }
    return created.id;
  }

  async initiateTransfer(request: TransferRequest): Promise<TransferResponse> {
    try {
      const destinationId = await this.ensurePayoutDestination(request);

      const payout = await this.request<BachsPayout>('/v1/payouts', {
        method: 'POST',
        extraHeaders: { 'Idempotency-Key': request.reference },
        body: JSON.stringify({
          destination: destinationId,
          amount: request.amountNGN.toFixed(2),
          reference: request.reference,
          narration: (request.narration || 'Kudi Payout').slice(0, 100)
        })
      });

      const mappedStatus = mapBachsTransferStatus(payout?.status);
      if (mappedStatus === 'failed') {
        return {
          reference: request.reference,
          status: 'failed',
          provider: this.id,
          providerReference: payout?.id,
          message: payout?.failure_reason || 'Bachs payout failed'
        };
      }

      // pending | processing → settled asynchronously via webhooks
      return {
        reference: request.reference,
        status: mappedStatus,
        provider: this.id,
        providerReference: payout?.id
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        reference: request.reference,
        status: 'failed',
        provider: this.id,
        message
      };
    }
  }

  async checkTransferStatus(reference: string): Promise<TransferResponse> {
    const list = await this.request<{ items?: BachsPayout[] } | BachsPayout[]>(
      `/v1/payouts?reference=${encodeURIComponent(reference)}`
    );
    const items: BachsPayout[] = Array.isArray(list) ? list : (list?.items ?? []);
    const payout = items[0];
    if (!payout?.id) {
      return { reference, status: 'pending', provider: this.id, message: 'Payout not found yet' };
    }

    const status = mapBachsTransferStatus(payout.status);
    return {
      reference,
      status,
      provider: this.id,
      providerReference: payout.id,
      message: payout.failure_reason || undefined
    };
  }

  async listSupportedBanks(): Promise<Array<{ code: string; name: string }>> {
    if (this.isConfigured()) {
      try {
        const data = await this.request<
          | {
              banks?: Array<Record<string, unknown>>;
              items?: Array<Record<string, unknown>>;
              data?: Array<Record<string, unknown>>;
            }
          | Array<Record<string, unknown>>
        >('/v1/reference/banks');
        const raw: Array<Record<string, unknown>> = Array.isArray(data)
          ? data
          : (data?.banks ?? data?.items ?? data?.data ?? []);
        const banks = raw
          .map((b) => ({
            code: String(b?.code || '').trim(),
            name: String(b?.name || b?.official_name || '').trim()
          }))
          .filter((b) => b.code && b.name);
        if (banks.length > 0) return banks;
      } catch {
        // fall through to shared Nigerian bank directory
      }
    }

    return NIGERIAN_BANKS.map((b) => ({ ...b }));
  }
}
