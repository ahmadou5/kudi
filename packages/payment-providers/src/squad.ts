import {
  PaymentProvider,
  PaymentProviderId,
  BankAccountResolution,
  TransferRequest,
  TransferResponse
} from '@kudi/types';
import { isPlaceholderAccountName, toSquadBankCode } from './bankCodes';

export class SquadProvider implements PaymentProvider {
  public readonly id = PaymentProviderId.SQUAD;
  public readonly name = 'Squad';

  private secretKey: string;
  private baseUrl: string;

  constructor(secretKey?: string, baseUrl: string = 'https://api-d.squadco.com') {
    if (!secretKey) {
      if (process.env.NODE_ENV === 'production') {
        throw new Error('[SquadProvider] SQUAD_SECRET_KEY is required in production environment.');
      }
    }
    this.secretKey = secretKey || '';
    this.baseUrl = baseUrl;
  }

  async resolveAccount(accountNumber: string, bankCode: string): Promise<BankAccountResolution> {
    const cleanAccount = String(accountNumber || '').replace(/\D/g, '');
    const cleanCode = String(bankCode || '').trim();
    const mappedCode = toSquadBankCode(cleanCode);
    const candidates = mappedCode !== cleanCode ? [mappedCode, cleanCode] : [cleanCode];

    let lastError: Error | null = null;
    for (const candidateCode of candidates) {
      try {
        const response = await fetch(`${this.baseUrl}/payout/account/lookup`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.secretKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            account_number: cleanAccount,
            bank_code: candidateCode
          })
        });

        const data = await response.json();
        if (!response.ok || (data.status && data.status !== 200)) {
          throw new Error(`Squad Account Resolution Failed: ${data.message || response.statusText}`);
        }

        const rawName = data?.data?.account_name ?? data?.account_name ?? '';
        const accountName = typeof rawName === 'string' ? rawName.trim() : '';
        if (isPlaceholderAccountName(accountName)) {
          throw new Error('Squad Account Resolution Failed: provider returned no valid account name');
        }

        return {
          accountNumber: data?.data?.account_number || cleanAccount,
          bankCode: candidateCode,
          accountName,
          provider: this.id
        };
      } catch (err: unknown) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    throw lastError || new Error('Squad Account Resolution Failed');
  }

  async initiateTransfer(request: TransferRequest): Promise<TransferResponse> {
    const squadBankCode = toSquadBankCode(request.bankCode);
    const response = await fetch(`${this.baseUrl}/payout/transfer`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.secretKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: Math.round(request.amountNGN * 100),
        bank_code: squadBankCode,
        account_number: request.accountNumber,
        account_name: request.accountName,
        transaction_reference: request.reference,
        remark: request.narration || 'Kudi Payout'
      })
    });

    const data = await response.json();
    if (!response.ok || data.status !== 200) {
      return {
        reference: request.reference,
        status: 'failed',
        provider: this.id,
        message: data.message || 'Squad transfer failed'
      };
    }

    // Squad settles asynchronously — confirm via transfer_successful / transfer_failed webhooks
    return {
      reference: request.reference,
      transferCode: data.data.transaction_reference,
      status: 'pending',
      provider: this.id,
      providerReference: data.data.squad_ref || data.data.transaction_reference
    };
  }

  async checkTransferStatus(reference: string): Promise<TransferResponse> {
    const response = await fetch(`${this.baseUrl}/payout/requery/${reference}`, {
      headers: { Authorization: `Bearer ${this.secretKey}` }
    });

    const data = await response.json();
    return {
      reference,
      status: response.ok && data.data?.transaction_status === 'success' ? 'success' : 'pending',
      provider: this.id,
      message: data.message
    };
  }

  async listSupportedBanks(): Promise<Array<{ code: string; name: string }>> {
    return [
      { code: '011', name: 'First Bank' },
      { code: '033', name: 'UBA' },
      { code: '044', name: 'Access Bank' },
      { code: '057', name: 'Zenith Bank' },
      { code: '058', name: 'GTBank' },
      { code: '035', name: 'Wema Bank' },
      { code: '070', name: 'Fidelity Bank' },
      { code: '214', name: 'FCMB' },
      { code: '221', name: 'Stanbic IBTC' },
      { code: '232', name: 'Sterling Bank' },
      { code: '050', name: 'Ecobank' },
      { code: '076', name: 'Polaris Bank' },
      { code: '50515', name: 'Moniepoint MFB' },
      { code: '50211', name: 'Kuda Bank' },
      { code: '999992', name: 'OPay' },
      { code: '999991', name: 'PalmPay' },
    ];
  }
}
