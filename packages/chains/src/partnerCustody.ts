import { CustodyProvider, CustodyTrack, DepositWallet } from '@kudi/types';

const PARTNER_TIMEOUT_MS = 15_000;

export class PartnerCustodyProvider implements CustodyProvider {
  public readonly track = CustodyTrack.TRACK_B_PARTNER;
  public readonly name = 'VASP Partner Custody (Busha / Quidax - Track B)';

  private partnerApiKey: string;
  private partnerApiUrl: string;

  constructor(partnerApiKey: string, partnerApiUrl: string = process.env.VASP_PARTNER_API_URL || '') {
    const trimmedKey = (partnerApiKey || '').trim();
    const trimmedUrl = (partnerApiUrl || '').trim().replace(/\/+$/, '');
    if (!trimmedKey || !trimmedUrl) {
      throw new Error(
        '[PartnerCustodyProvider] Partner API key and partner API URL are both required (failing closed).'
      );
    }
    this.partnerApiKey = trimmedKey;
    this.partnerApiUrl = trimmedUrl;
  }

  private assertConfigured(): void {
    if (!this.partnerApiKey || !this.partnerApiUrl) {
      throw new Error('[PartnerCustodyProvider] Missing partner credentials (failing closed).');
    }
  }

  /**
   * Dynamically resolve the settlement currency symbol from the chain slug and optional
   * token contract/symbol hint instead of hardcoding `solana ? USDC : AUSD`.
   */
  private resolveCurrency(chain: string, tokenHint?: string): string {
    const trimmedHint = (tokenHint || '').trim();
    if (trimmedHint) {
      const ausdContract = (process.env.AUSD_TOKEN_ADDRESS || '').trim().toLowerCase();
      if (ausdContract && trimmedHint.toLowerCase() === ausdContract) {
        return 'AUSD';
      }
      // If caller passed a clean ticker symbol (e.g. USDC, USDT, AUSD, EURC)
      if (/^[A-Za-z0-9]{2,12}$/.test(trimmedHint) && !trimmedHint.startsWith('0x')) {
        return trimmedHint.toUpperCase();
      }
    }

    const normalizedChain = (chain || '').trim().toLowerCase();
    if (normalizedChain === 'monad' || normalizedChain.startsWith('monad-')) {
      return (process.env.MONAD_TOKEN_SYMBOL || 'AUSD').toUpperCase();
    }
    return 'USDC';
  }

  async generateWallet(userId: string, chain: string, tokenSymbol?: string): Promise<DepositWallet> {
    this.assertConfigured();
    const currency = this.resolveCurrency(chain, tokenSymbol);

    const res = await fetch(`${this.partnerApiUrl}/addresses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.partnerApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        currency,
        network: chain,
        user_id: userId
      }),
      signal: AbortSignal.timeout(PARTNER_TIMEOUT_MS)
    });

    if (!res.ok) {
      throw new Error(
        `[PartnerCustody] Failed to generate wallet: ${res.status} ${(await res.text().catch(() => '')).slice(0, 200)}`
      );
    }

    const data = (await res.json()) as { id?: string; address?: string };
    if (!data?.address) {
      throw new Error('[PartnerCustody] Partner API returned no deposit address.');
    }

    return {
      address: data.address,
      chain,
      metadata: {
        partnerAddressId: data.id,
        currency,
        createdAt: new Date().toISOString()
      }
    };
  }

  async getWalletBalance(
    address: string,
    chain: string,
    tokenAddress?: string,
    tokenDecimals?: number
  ): Promise<string> {
    this.assertConfigured();

    const params = new URLSearchParams();
    if (chain) params.set('chain', chain);
    if (tokenAddress) params.set('token_address', tokenAddress);
    params.set('currency', this.resolveCurrency(chain, tokenAddress));

    const res = await fetch(
      `${this.partnerApiUrl}/wallets/${encodeURIComponent(address)}/balance?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${this.partnerApiKey}`,
          'Content-Type': 'application/json'
        },
        signal: AbortSignal.timeout(PARTNER_TIMEOUT_MS)
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(
        `[PartnerCustody] Failed to get wallet balance from VASP partner (${res.status}): ${errText.slice(0, 200)}`
      );
    }

    const data = (await res.json()) as {
      balance?: string | number;
      available_balance?: string | number;
      amount?: string | number;
    };
    const rawBalance = data.balance ?? data.available_balance ?? data.amount;
    const numeric = Number(rawBalance);
    if (rawBalance === undefined || rawBalance === null || !Number.isFinite(numeric)) {
      throw new Error('[PartnerCustody] VASP partner balance response missing numeric balance.');
    }

    const precision = Math.min(Math.max(tokenDecimals ?? 6, 2), 8);
    return numeric.toFixed(precision);
  }

  async verifyDepositTransaction(txHash: string, chain: string): Promise<{
    confirmed: boolean;
    amount: string;
    sender: string;
    tokenAddress: string;
    blockNumber?: number;
  }> {
    this.assertConfigured();

    try {
      const params = new URLSearchParams();
      if (chain) params.set('chain', chain);
      const res = await fetch(
        `${this.partnerApiUrl}/transactions/${encodeURIComponent(txHash)}?${params.toString()}`,
        {
          headers: {
            Authorization: `Bearer ${this.partnerApiKey}`,
            'Content-Type': 'application/json'
          },
          signal: AbortSignal.timeout(PARTNER_TIMEOUT_MS)
        }
      );
      if (res.ok) {
        const data = (await res.json()) as {
          status?: string;
          amount?: string | number;
          sender?: string;
          from?: string;
          currency?: string;
          token_address?: string;
          block_number?: number;
          slot?: number;
        };
        const senderRaw = data.sender ?? data.from;
        const sender = typeof senderRaw === 'string' ? senderRaw.trim() : '';
        return {
          confirmed:
            data.status === 'completed' ||
            data.status === 'confirmed' ||
            data.status === 'success',
          amount: String(data.amount ?? '0.00'),
          sender,
          tokenAddress: data.token_address || data.currency || this.resolveCurrency(chain),
          blockNumber: data.block_number ?? data.slot
        };
      }
    } catch (err) {
      console.warn(
        '[PartnerCustody] VASP Partner Tx verification query failed:',
        err instanceof Error ? err.message : err
      );
    }

    // Fail closed: never synthesize a confirmed deposit or fake sender.
    return {
      confirmed: false,
      amount: '0.00',
      sender: '',
      tokenAddress: '',
      blockNumber: undefined
    };
  }
}

