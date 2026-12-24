import { createHmac, randomBytes } from 'node:crypto';
import {
  GlobalFiatCurrency,
  GlobalFiatProvider,
  GlobalFiatProviderId,
  GlobalPayoutRequest,
  GlobalPayoutResponse,
  GlobalVirtualAccountDetails,
  GlobalVirtualAccountRequest,
} from '@kudi/types';
import { PROVIDER_REQUEST_TIMEOUT_MS, isRealCredential } from './bankCodes';

const BVNK_BASE_URL_LIVE = 'https://api.bvnk.com';
const BVNK_BASE_URL_SANDBOX = 'https://api.sandbox.bvnk.com';

const BVNK_SUCCESS_STATUSES = new Set(['COMPLETE', 'COMPLETED', 'PAID', 'SETTLED', 'SUCCESS']);
const BVNK_FAILED_STATUSES = new Set([
  'FAILED',
  'REJECTED',
  'CANCELLED',
  'CANCELED',
  'EXPIRED',
  'RETURNED',
]);

export interface HawkHeaderParams {
  id: string;
  secret: string;
  method: string;
  url: string;
  ts?: string;
  nonce?: string;
}

/**
 * Builds an RFC-compliant Hawk v1 HMAC-SHA256 Authorization header:
 * `Authorization: Hawk id="...", ts="...", nonce="...", mac="..."`
 * computed over the normalized payload string:
 * `hawk.1.header\n<ts>\n<nonce>\n<METHOD>\n<path>\n<host>\n<port>\n\n\n`
 */
export function buildHawkAuthHeader(params: HawkHeaderParams): string {
  const parsed = new URL(params.url);
  const ts = params.ts ?? Math.floor(Date.now() / 1000).toString();
  const nonce = params.nonce ?? randomBytes(8).toString('hex');
  const method = params.method.toUpperCase();
  const resource = `${parsed.pathname}${parsed.search}`;
  const host = parsed.hostname.toLowerCase();
  const port = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');

  const normalized = `hawk.1.header\n${ts}\n${nonce}\n${method}\n${resource}\n${host}\n${port}\n\n\n`;
  const mac = createHmac('sha256', params.secret).update(normalized, 'utf8').digest('base64');

  return `Hawk id="${params.id}", ts="${ts}", nonce="${nonce}", mac="${mac}"`;
}

export function mapBvnkStatus(rawStatus: unknown): 'success' | 'failed' | 'pending' {
  const normalized = String(rawStatus ?? '').trim().toUpperCase();
  if (BVNK_SUCCESS_STATUSES.has(normalized)) return 'success';
  if (BVNK_FAILED_STATUSES.has(normalized)) return 'failed';
  return 'pending';
}

/**
 * BVNK Global Fiat & Stablecoin Provider
 * Supports USD (ACH / Wire), GBP (Faster Payments), and EUR (SEPA).
 * Uses Hawk HMAC-SHA256 request authentication.
 * Docs: https://docs.bvnk.com
 */
export class BvnkProvider implements GlobalFiatProvider {
  public readonly id = GlobalFiatProviderId.BVNK;
  public readonly name = 'BVNK';
  public readonly supportedCurrencies: GlobalFiatCurrency[] = ['USD', 'GBP', 'EUR'];

  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly baseUrl: string;
  private readonly merchantId: string;

  constructor(apiKey?: string, apiSecret?: string, baseUrl?: string, merchantId?: string) {
    this.apiKey = (apiKey || process.env.BVNK_API_KEY || '').trim();
    this.apiSecret = (apiSecret || process.env.BVNK_API_SECRET || '').trim();
    this.merchantId = (merchantId || process.env.BVNK_MERCHANT_ID || '').trim();
    const defaultBaseUrl =
      process.env.NODE_ENV === 'production' ? BVNK_BASE_URL_LIVE : BVNK_BASE_URL_SANDBOX;
    this.baseUrl = (baseUrl || process.env.BVNK_BASE_URL || defaultBaseUrl).replace(/\/$/, '');
  }

  public isConfigured(): boolean {
    return isRealCredential(this.apiKey) && isRealCredential(this.apiSecret);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error('BVNK credentials (BVNK_API_KEY / BVNK_API_SECRET) are not configured.');
    }

    const fullUrl = `${this.baseUrl}${path}`;
    const authorization = buildHawkAuthHeader({
      id: this.apiKey,
      secret: this.apiSecret,
      method,
      url: fullUrl,
    });

    const headers: Record<string, string> = {
      Authorization: authorization,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const res = await fetch(fullUrl, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
    });

    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(json?.message || json?.error || `BVNK HTTP ${res.status}`);
    }
    return json as T;
  }

  public async provisionVirtualAccount(
    req: GlobalVirtualAccountRequest
  ): Promise<GlobalVirtualAccountDetails> {
    const channelPayload: Record<string, unknown> = {
      ...(this.merchantId ? { merchantId: this.merchantId } : {}),
      payCurrency: req.currency,
      displayCurrency: req.currency,
      reference: `kudi-${req.userId}-${req.currency}`,
      customer: {
        name: req.fullName,
        email: req.email,
        ...(req.country ? { country: req.country } : {}),
      },
    };

    const data = await this.request<any>('POST', '/api/v2/channel', channelPayload);

    const bank = data?.bankDetails || data?.depositDetails || {};
    const railMap: Record<GlobalFiatCurrency, string> = {
      USD: 'ACH / Wire',
      GBP: 'FPS',
      EUR: 'SEPA',
    };

    return {
      provider: this.id,
      currency: req.currency,
      accountNumber:
        req.currency === 'EUR'
          ? bank.iban || data?.uuid || ''
          : bank.accountNumber || data?.uuid || '',
      accountName: bank.accountHolderName || req.fullName,
      bankName: bank.bankName || `BVNK ${req.currency} Account`,
      bankCode: bank.sortCode || bank.routingNumber || bank.bic || 'BVNK',
      railLabel: railMap[req.currency],
      routingNumber: bank.routingNumber || undefined,
      iban: bank.iban || undefined,
      bic: bank.bic || undefined,
      sortCode: bank.sortCode || undefined,
      bankAddress: bank.bankAddress || bank.address || undefined,
      externalAccountId: data?.uuid || data?.id,
      metadata: {
        ...(this.merchantId ? { merchantId: this.merchantId } : {}),
        ...(data?.uuid || data?.id ? { channelId: data?.uuid || data?.id } : {}),
      },
    };
  }

  public async initiatePayout(req: GlobalPayoutRequest): Promise<GlobalPayoutResponse> {
    const payoutPayload: Record<string, unknown> = {
      ...(this.merchantId ? { merchantId: this.merchantId } : {}),
      reference: req.reference,
      currency: req.currency,
      payCurrency: req.currency,
      displayCurrency: req.currency,
      amount: Number(req.amount.toFixed(2)),
      beneficiary: {
        name: req.recipientName,
        ...(req.accountNumber ? { accountNumber: req.accountNumber } : {}),
        ...(req.routingNumber ? { routingNumber: req.routingNumber } : {}),
        ...(req.accountType ? { accountType: req.accountType } : {}),
        ...(req.bankName ? { bankName: req.bankName } : {}),
        ...(req.sortCode ? { sortCode: req.sortCode } : {}),
        ...(req.iban ? { iban: req.iban } : {}),
        ...(req.bic ? { bic: req.bic } : {}),
      },
      description: req.narration || `Kudi ${req.currency} payout`,
    };

    try {
      const data = await this.request<any>('POST', '/api/v1/payout', payoutPayload);
      return {
        reference: req.reference,
        provider: this.id,
        providerReference: data?.uuid || data?.id || req.reference,
        status: mapBvnkStatus(data?.status),
        message: data?.status || 'Payout initiated via BVNK',
      };
    } catch (err: any) {
      return {
        reference: req.reference,
        provider: this.id,
        status: 'failed',
        message: err?.message || 'BVNK payout failed',
      };
    }
  }

  public async checkPayoutStatus(reference: string): Promise<GlobalPayoutResponse> {
    try {
      const data = await this.request<any>('GET', `/api/v1/payout/${encodeURIComponent(reference)}`);
      return {
        reference,
        provider: this.id,
        providerReference: data?.uuid || data?.id || reference,
        status: mapBvnkStatus(data?.status),
        message: data?.status,
      };
    } catch (err: any) {
      return {
        reference,
        provider: this.id,
        status: 'pending',
        message: err?.message || 'Could not verify BVNK payout status',
      };
    }
  }
}
