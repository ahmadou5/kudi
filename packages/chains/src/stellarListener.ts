import { ChainTokenConfig, ChainType, StellarChainConfig } from '@kudi/types';

export interface StellarDepositEvent {
  /** Composite unique signature `${txHash}:${operationId}` so multi-operation Stellar transactions never drop subsequent ops. */
  signature: string;
  /** Raw Stellar transaction hash (64-char hex) for explorer links & on-chain lookups. */
  txHash: string;
  /** Horizon operation ID (`rec.id`). */
  operationId: string;
  userWalletAddress: string;
  amountToken: string;
  tokenSymbol: string;
  assetIssuer: string;
  ledger?: number;
  confirmed: boolean;
}

const DEFAULT_TESTNET_HORIZON = 'https://horizon-testnet.stellar.org';
const DEFAULT_PUBLIC_HORIZON = 'https://horizon.stellar.org';
const DEFAULT_TESTNET_USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const DEFAULT_PUBLIC_USDC_ISSUER = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';

const HORIZON_TIMEOUT_MS = 15_000;
const PAGE_SIZE = 25;
const MAX_PAGES_PER_POLL = 10;

export class StellarListener {
  private config: StellarChainConfig;
  private lastCursorMap: Map<string, string> = new Map();

  constructor(config?: Partial<StellarChainConfig>) {
    const isProd = process.env.NODE_ENV === 'production';
    const network: 'testnet' | 'public' =
      config?.network ||
      (process.env.STELLAR_NETWORK === 'public'
        ? 'public'
        : process.env.STELLAR_NETWORK === 'testnet'
          ? 'testnet'
          : isProd
            ? 'public'
            : 'testnet');

    const defaultHorizon = network === 'public' ? DEFAULT_PUBLIC_HORIZON : DEFAULT_TESTNET_HORIZON;
    const defaultIssuer = network === 'public' ? DEFAULT_PUBLIC_USDC_ISSUER : DEFAULT_TESTNET_USDC_ISSUER;
    const fallbackRaw = (config?.horizonUrlFallback ?? process.env.STELLAR_HORIZON_URL_FALLBACK ?? '').replace(/\/+$/, '');

    this.config = {
      id: config?.id || 'stellar',
      name: config?.name || (network === 'public' ? 'Stellar Public' : 'Stellar Testnet'),
      type: ChainType.STELLAR,
      horizonUrl: (config?.horizonUrl || process.env.STELLAR_HORIZON_URL || defaultHorizon).replace(/\/+$/, ''),
      horizonUrlFallback: fallbackRaw || undefined,
      network,
      usdcIssuer: config?.usdcIssuer || process.env.STELLAR_USDC_ISSUER || defaultIssuer,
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
      horizonUrlFallback:
        patch.horizonUrlFallback !== undefined
          ? patch.horizonUrlFallback?.replace(/\/+$/, '') || undefined
          : this.config.horizonUrlFallback
    };
  }

  public getConfig(): StellarChainConfig {
    return { ...this.config };
  }

  public getLastCursor(address: string): string | undefined {
    return this.lastCursorMap.get(address);
  }

  public resetCursor(address?: string): void {
    if (address) {
      this.lastCursorMap.delete(address);
    } else {
      this.lastCursorMap.clear();
    }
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
    const bases = [this.config.horizonUrl, this.config.horizonUrlFallback].filter(
      (u): u is string => Boolean(u && u.trim())
    );
    if (bases.length === 0) {
      throw new Error('[StellarListener] No Horizon URL configured');
    }

    let lastErr: Error | null = null;
    for (const base of bases) {
      try {
        const res = await fetch(`${base}${path}`, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(HORIZON_TIMEOUT_MS)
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
   *
   * - Tracks per-account paging cursor (`lastCursorMap`) and paginates forward
   *   in pages of 25 (capped at `MAX_PAGES_PER_POLL`) so burst transfers >25 per
   *   poll are never dropped.
   * - Uses composite unique signature `${transaction_hash}:${operation_id}` while
   *   also exposing raw `txHash` and `operationId` so multi-operation Stellar
   *   transactions never drop subsequent payment operations.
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

    const extractEvent = (
      rec: any,
      address: string,
      seenThisPoll: Set<string>
    ): { event: StellarDepositEvent | null; alreadyProcessed: boolean } => {
      if (!rec || rec.transaction_successful !== true) {
        return { event: null, alreadyProcessed: false };
      }
      if (
        rec.type !== 'payment' &&
        rec.type !== 'path_payment_strict_receive' &&
        rec.type !== 'path_payment_strict_send'
      ) {
        return { event: null, alreadyProcessed: false };
      }
      if (rec.to !== address) {
        return { event: null, alreadyProcessed: false };
      }

      const txHash: string = typeof rec.transaction_hash === 'string' ? rec.transaction_hash : '';
      const operationId: string = rec.id !== undefined && rec.id !== null ? String(rec.id) : '';
      if (!txHash) {
        return { event: null, alreadyProcessed: false };
      }

      const compositeSignature = operationId ? `${txHash}:${operationId}` : txHash;
      if (
        seenThisPoll.has(compositeSignature) ||
        processedSignatures.has(compositeSignature) ||
        processedSignatures.has(txHash)
      ) {
        return { event: null, alreadyProcessed: true };
      }
      seenThisPoll.add(compositeSignature);

      const assetCode = typeof rec.asset_code === 'string' ? rec.asset_code.toUpperCase() : '';
      const assetIssuer = typeof rec.asset_issuer === 'string' ? rec.asset_issuer.trim() : '';
      const matchedToken = tokenLookup.get(`${assetCode}:${assetIssuer}`);
      if (!matchedToken) {
        return { event: null, alreadyProcessed: false };
      }

      const amountNum = Number(rec.amount);
      if (!Number.isFinite(amountNum) || amountNum <= 0) {
        return { event: null, alreadyProcessed: false };
      }

      return {
        alreadyProcessed: false,
        event: {
          signature: compositeSignature,
          txHash,
          operationId,
          userWalletAddress: address,
          amountToken: amountNum.toFixed(Math.min(matchedToken.decimals || 6, 7)),
          tokenSymbol: matchedToken.symbol,
          assetIssuer,
          ledger: typeof rec.ledger === 'number' ? rec.ledger : undefined,
          confirmed: true
        }
      };
    };

    for (const address of watchedAddresses) {
      if (!address || !/^G[A-Z2-7]{55}$/.test(address)) continue;

      const seenThisPoll = new Set<string>();
      const existingCursor = this.lastCursorMap.get(address);

      try {
        if (existingCursor) {
          // Subsequent poll: walk strictly forward from lastCursor so bursts >25 are never missed
          let cursor = existingCursor;
          for (let page = 0; page < MAX_PAGES_PER_POLL; page += 1) {
            const data = await this.fetchHorizonJson(
              `/accounts/${address}/payments?order=asc&cursor=${encodeURIComponent(cursor)}&limit=${PAGE_SIZE}&include_failed=false`
            );
            if (!data) break;
            const records: any[] = data?._embedded?.records || [];
            if (records.length === 0) break;

            for (const rec of records) {
              const { event } = extractEvent(rec, address, seenThisPoll);
              if (event) events.push(event);
            }

            const lastToken = records[records.length - 1]?.paging_token;
            if (typeof lastToken === 'string' && lastToken) {
              cursor = lastToken;
              this.lastCursorMap.set(address, cursor);
            }

            if (records.length < PAGE_SIZE) break;
          }
        } else {
          // Initial poll: walk backwards from newest until hitting already-processed records or page cap
          let cursor: string | undefined;
          let newestPagingToken: string | undefined;
          let allPagesSucceeded = true;

          for (let page = 0; page < MAX_PAGES_PER_POLL; page += 1) {
            const cursorQuery = cursor ? `&cursor=${encodeURIComponent(cursor)}` : '';
            const data = await this.fetchHorizonJson(
              `/accounts/${address}/payments?order=desc&limit=${PAGE_SIZE}&include_failed=false${cursorQuery}`
            );
            if (!data) {
              allPagesSucceeded = page > 0;
              break;
            }
            const records: any[] = data?._embedded?.records || [];
            if (records.length === 0) break;

            if (page === 0 && typeof records[0]?.paging_token === 'string' && records[0].paging_token) {
              newestPagingToken = records[0].paging_token;
            }

            let sawProcessed = false;
            for (const rec of records) {
              const { event, alreadyProcessed } = extractEvent(rec, address, seenThisPoll);
              if (alreadyProcessed) sawProcessed = true;
              if (event) events.push(event);
            }

            const oldestToken = records[records.length - 1]?.paging_token;
            if (records.length < PAGE_SIZE || sawProcessed || !oldestToken) {
              break;
            }
            cursor = oldestToken;
          }

          if (allPagesSucceeded && newestPagingToken) {
            this.lastCursorMap.set(address, newestPagingToken);
          }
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


