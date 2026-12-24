import { createHash } from 'node:crypto';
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

const CJ_BASE_URL_LIVE = 'https://client.clearjunction.com';
const CJ_BASE_URL_SANDBOX = 'https://sandbox.clearjunction.com';

const CJ_SUCCESS_STATUSES = new Set(['settled', 'captured', 'completed', 'paid']);
const CJ_FAILED_STATUSES = new Set([
  'declined',
  'rejected',
  'failed',
  'returned',
  'canceled',
  'cancelled',
  'expired',
]);

function sha512Hex(value: string): string {
  return createHash('sha512').update(value, 'utf8').digest('hex');
}

/**
 * Computes Clear Junction's SHA-512 request signature:
 * `sha512(apiKey.toUpperCase() + date + sha512(apiPassword).toUpperCase() + body.toUpperCase())`
 * sent in the `Authorization: Bearer <signature>` header alongside `X-API-KEY` and `Date` (UTC ISO).
 */
export function computeClearJunctionSignature(
  apiKey: string,
  apiPassword: string,
  dateIso: string,
  rawBody: string = ''
): string {
  const passwordHash = sha512Hex(apiPassword).toUpperCase();
  const payload = `${apiKey.toUpperCase()}${dateIso}${passwordHash}${rawBody.toUpperCase()}`;
  return sha512Hex(payload);
}

export function mapClearJunctionStatus(rawStatus: unknown): 'success' | 'failed' | 'pending' {
  const normalized = String(rawStatus ?? '').trim().toLowerCase();
  if (CJ_SUCCESS_STATUSES.has(normalized)) return 'success';
  if (CJ_FAILED_STATUSES.has(normalized)) return 'failed';
  return 'pending';
}

function splitName(fullName: string): { firstName: string; lastName: string } {
  const parts = (fullName || 'Kudi User').trim().split(/\s+/).filter(Boolean);
  const firstName = parts[0] || 'Kudi';
  const lastName = parts.slice(1).join(' ') || firstName;
  return { firstName, lastName };
}

/**
 * Clear Junction Global Fiat Provider (FCA-regulated UK / EU clearing partner)
 * Supports GBP (Faster Payments), EUR (SEPA Instant), and USD (Wire / ACH).
 * Docs: https://docs.clearjunction.com
 */
export class ClearJunctionProvider implements GlobalFiatProvider {
  public readonly id = GlobalFiatProviderId.CLEAR_JUNCTION;
  public readonly name = 'Clear Junction';
  public readonly supportedCurrencies: GlobalFiatCurrency[] = ['GBP', 'EUR', 'USD'];

  private readonly apiKey: string;
  private readonly apiPassword: string;
  private readonly baseUrl: string;

  constructor(apiKey?: string, apiPassword?: string, baseUrl?: string) {
    this.apiKey = (apiKey || process.env.CLEAR_JUNCTION_API_KEY || '').trim();
    this.apiPassword = (apiPassword || process.env.CLEAR_JUNCTION_API_PASSWORD || '').trim();
    const defaultBaseUrl =
      process.env.NODE_ENV === 'production' ? CJ_BASE_URL_LIVE : CJ_BASE_URL_SANDBOX;
    this.baseUrl = (baseUrl || process.env.CLEAR_JUNCTION_BASE_URL || defaultBaseUrl).replace(
      /\/$/,
      ''
    );
  }

  public isConfigured(): boolean {
    return isRealCredential(this.apiKey) && isRealCredential(this.apiPassword);
  }

  public getBaseUrl(): string {
    return this.baseUrl;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (!this.isConfigured()) {
      throw new Error(
        'Clear Junction credentials (CLEAR_JUNCTION_API_KEY / CLEAR_JUNCTION_API_PASSWORD) are not configured.'
      );
    }

    const dateIso = new Date().toISOString();
    const rawBody = body !== undefined ? JSON.stringify(body) : '';
    const signature = computeClearJunctionSignature(
      this.apiKey,
      this.apiPassword,
      dateIso,
      rawBody
    );

    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        'X-API-KEY': this.apiKey,
        Date: dateIso,
        Authorization: `Bearer ${signature}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: body !== undefined ? rawBody : undefined,
      signal: AbortSignal.timeout(PROVIDER_REQUEST_TIMEOUT_MS),
    });

    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) {
      throw new Error(
        json?.messages?.[0]?.details || json?.message || `Clear Junction HTTP ${res.status}`
      );
    }
    return json as T;
  }

  public async provisionVirtualAccount(
    req: GlobalVirtualAccountRequest
  ): Promise<GlobalVirtualAccountDetails> {
    const { firstName, lastName } = splitName(req.fullName);

    const data = await this.request<any>('POST', '/v7/gate/allocate/v3/create/iban', {
      clientOrder: `kudi-va-${req.userId}-${req.currency}`,
      currency: req.currency,
      registrant: {
        clientCustomerId: req.userId,
        individual: {
          firstName,
          lastName,
          email: req.email,
          ...(req.country ? { country: req.country } : {}),
        },
      },
    });

    const railMap: Record<GlobalFiatCurrency, string> = {
      GBP: 'FPS',
      EUR: 'SEPA',
      USD: 'ACH / Wire',
    };

    return {
      provider: this.id,
      currency: req.currency,
      accountNumber:
        req.currency === 'EUR' ? data?.iban || '' : data?.accountNumber || data?.iban || '',
      accountName: req.fullName,
      bankName: data?.bankName || 'Clear Junction Ltd',
      bankCode: data?.sortCode || data?.routingNumber || data?.bic || 'CLJUGB21',
      railLabel: railMap[req.currency],
      iban: data?.iban || undefined,
      bic: data?.bic || 'CLJUGB21',
      sortCode: data?.sortCode || undefined,
      routingNumber: data?.routingNumber || undefined,
      bankAddress: data?.bankAddress || undefined,
      externalAccountId: data?.orderReference,
      metadata: data?.orderReference ? { orderReference: data.orderReference } : undefined,
    };
  }

  private buildPayeeRequisite(req: GlobalPayoutRequest): Record<string, unknown> {
    const cleanSortCode = req.sortCode ? req.sortCode.replace(/\D/g, '') : undefined;
    const cleanRouting = req.routingNumber ? req.routingNumber.replace(/\D/g, '') : undefined;
    const cleanAccount = req.accountNumber ? req.accountNumber.replace(/\s+/g, '') : undefined;
    const cleanIban = req.iban ? req.iban.replace(/\s+/g, '').toUpperCase() : undefined;
    const cleanBic = req.bic ? req.bic.trim().toUpperCase() : undefined;

    if (req.currency === 'GBP') {
      return {
        ...(cleanSortCode ? { sortCode: cleanSortCode } : {}),
        ...(cleanAccount ? { accountNumber: cleanAccount } : {}),
        ...(cleanIban ? { iban: cleanIban } : {}),
        ...(cleanBic ? { bic: cleanBic } : {}),
      };
    }

    if (req.currency === 'EUR') {
      return {
        ...(cleanIban ? { iban: cleanIban } : {}),
        ...(cleanBic ? { bic: cleanBic } : {}),
        ...(cleanAccount ? { accountNumber: cleanAccount } : {}),
      };
    }

    // USD Wire / ACH
    return {
      ...(cleanRouting ? { routingNumber: cleanRouting } : {}),
      ...(cleanAccount ? { accountNumber: cleanAccount } : {}),
      ...(cleanBic ? { bic: cleanBic } : {}),
      ...(cleanIban ? { iban: cleanIban } : {}),
      ...(req.accountType ? { accountType: req.accountType } : {}),
      ...(req.bankName ? { bankName: req.bankName.trim() } : {}),
    };
  }

  public async initiatePayout(req: GlobalPayoutRequest): Promise<GlobalPayoutResponse> {
    const endpointMap: Record<GlobalFiatCurrency, string> = {
      GBP: '/v7/gate/payout/bankTransfer/fps',
      EUR: '/v7/gate/payout/bankTransfer/sepa',
      USD: '/v7/gate/payout/bankTransfer/wire',
    };

    const { firstName, lastName } = splitName(req.recipientName);
    const payeeRequisite = this.buildPayeeRequisite(req);

    const payload = {
      clientOrder: req.reference,
      currency: req.currency,
      amount: Number(req.amount.toFixed(2)),
      description: req.narration || `Kudi ${req.currency} transfer`,
      payee: {
        individual: {
          firstName,
          lastName,
        },
      },
      payeeRequisite,
    };

    try {
      const data = await this.request<any>('POST', endpointMap[req.currency], payload);
      return {
        reference: req.reference,
        provider: this.id,
        providerReference: data?.orderReference || req.reference,
        status: mapClearJunctionStatus(data?.status),
        message: data?.status || 'Payout submitted via Clear Junction',
      };
    } catch (err: any) {
      return {
        reference: req.reference,
        provider: this.id,
        status: 'failed',
        message: err?.message || 'Clear Junction payout failed',
      };
    }
  }

  public async checkPayoutStatus(reference: string): Promise<GlobalPayoutResponse> {
    try {
      const data = await this.request<any>(
        'GET',
        `/v7/gate/status/payout/clientOrder/${encodeURIComponent(reference)}`
      );
      return {
        reference,
        provider: this.id,
        providerReference: data?.orderReference || reference,
        status: mapClearJunctionStatus(data?.status),
        message: data?.status,
      };
    } catch (err: any) {
      return {
        reference,
        provider: this.id,
        status: 'pending',
        message: err?.message || 'Could not verify Clear Junction payout status',
      };
    }
  }
}
