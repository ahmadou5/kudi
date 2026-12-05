import { ChainTokenConfig, ChainType, StellarChainConfig } from '@kudi/types';

export interface StellarDepositEvent {
  signature: string;
  userWalletAddress: string;
  amountToken: string;
  tokenSymbol: string;
  assetIssuer: string;
  ledger?: number;
  confirmed: boolean;
}

const DEFAULT_TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
const DEFAULT_TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

export class StellarListener {
  private config: StellarChainConfig;

  constructor(config?: Partial<StellarChainConfig>) {
    this.config = {
      id: config?.id || 'stellar',
      name: config?.name || 'Stellar Testnet',
      type: ChainType.STELLAR,
      horizonUrl: (config?.horizonUrl || process.env.STELLAR_HORIZON_URL || DEFAULT_TESTNET_HORIZON).replace(/\/+$/, ''),
      horizonUrlFallback: config?.horizonUrlFallback?.replace(/\/+$/, ''),
      network: config?.network || (process.env.STELLAR_NETWORK === 'public' ? 'public' : 'testnet'),
      usdcIssuer: config?.usdcIssuer || process.env.STELLAR_USDC_ISSUER || DEFAULT_TESTNET_USDC_ISSUER,
      tokens: config?.tokens,
      confirmationThreshold: config?.confirmationThreshold ?? 1,
      enabled: config?.enabled ?? true
    };
  }

  public updateConfig(patch: Partial<StellarChainConfig>): void {
    this.config = {
      ...this.config,
      ...patch,
      horizonUrl: (patch.horizonUrl || this.config.horizonUrl).replace(/\/+$/, ''),
      horizonUrlFallback: patch.horizonUrlFallback !== undefined
        ? patch.horizonUrlFallback?.replace(/\/+$/, '')
        : this.config.horizonUrlFallback
    };
  }

  public getConfig(): StellarChainConfig {
    return { ...this.config };
  }

  private getEnabledDepositTokens(): ChainTokenConfig[] {
    if (Array.isArray(this.config.tokens) && this.config.tokens.length > 0) {
      return this.config.tokens.filter((t) => t.enabled && t.depositsEnabled !== false && t.contractAddress);
    }
    return [
      {
        symbol: 'USDC',
        name: 'USD Coin',
        contractAddress: this.config.usdcIssuer,
        decimals: 7,
        enabled: true,
        depositsEnabled: true,
        withdrawalsEnabled: true,
        isDefault: true
      }
    ];
  }

  private async fetchHorizonJson(path: string): Promise<any | null> {
    const bases = [this.config.horizonUrl, this.config.horizonUrlFallback].filter(Boolean) as string[];
    let lastErr: Error | null = null;

    for (const base of bases) {
      try {
        const res = await fetch(`${base}${path}`, {
          headers: { Accept: 'application/json' }
        });
        if (res.status === 404) {
          // Account not yet activated on Stellar — not an error
          return null;
        }
        if (!res.ok) {
          const text = await res.text().catch(() => '');
          lastErr = new Error(`Horizon HTTP ${res.status}: ${text.slice(0, 120)}`);
          continue;
        }
        return await res.json();
      } catch (err) {
        lastErr = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (lastErr) throw lastErr;
    return null;
  }

  /**
   * Polls Stellar Horizon `/accounts/{addr}/payments` for confirmed incoming
   * stablecoin payments across all enabled deposit tokens.
   * Stellar transactions are finalized immediately upon ledger close (SCP).
   */
  public async pollStellarForDeposits(
    watchedAddresses: string[],
    processedSignatures: Set<string> = new Set()
  ): Promise<StellarDepositEvent[]> {
    const events: StellarDepositEvent[] = [];
    const tokens = this.getEnabledDepositTokens();
    if (tokens.length === 0) return events;

    // Build lookup key: "SYMBOL:ISSUER" -> token config
    const tokenLookup = new Map<string, ChainTokenConfig>();
    for (const t of tokens) {
      tokenLookup.set(`${t.symbol.toUpperCase()}:${t.contractAddress.trim()}`, t);
    }

    for (const address of watchedAddresses) {
      if (!address || !/^G[A-Z2-7]{55}$/.test(address)) continue;

      try {
        const data = await this.fetchHorizonJson(
          `/accounts/${address}/payments?order=desc&limit=25&include_failed=false`
        );
        const records: any[] = data?._embedded?.records || [];

        for (const rec of records) {
          if (!rec || rec.transaction_successful !== true) continue;
          if (rec.type !== 'payment' && rec.type !== 'path_payment_strict_receive' && rec.type !== 'path_payment_strict_send') {
            continue;
          }
          if (rec.to !== address) continue;

          const txHash: string = rec.transaction_hash;
          if (!txHash || processedSignatures.has(txHash)) continue;

          const assetCode = typeof rec.asset_code === 'string' ? rec.asset_code.toUpperCase() : '';
          const assetIssuer = typeof rec.asset_issuer === 'string' ? rec.asset_issuer.trim() : '';
          const matchedToken = tokenLookup.get(`${assetCode}:${assetIssuer}`);
          if (!matchedToken) continue;

          const amountNum = Number(rec.amount);
          if (!Number.isFinite(amountNum) || amountNum <= 0) continue;

          events.push({
            signature: txHash,
            userWalletAddress: address,
            amountToken: amountNum.toFixed(Math.min(matchedToken.decimals || 6, 7)),
            tokenSymbol: matchedToken.symbol,
            assetIssuer,
            confirmed: true
          });
        }
      } catch (err) {
        console.warn(
          `[StellarListener] Polling failed for ${address.slice(0, 8)}...:`,
          err instanceof Error ? err.message : err
        );
      }
    }

    return events;
  }
}

