import { EVMChainConfig } from '@kudi/types';

const RPC_TIMEOUT_MS = 15_000;
const MAX_TOPICS_PER_BATCH = 50;

function formatTokenUnits(raw: bigint, decimals: number): string {
  const zero = BigInt(0);
  const negative = raw < zero;
  const abs = negative ? -raw : raw;
  const safeDecimals = Math.max(0, Math.floor(decimals));
  const base = BigInt('1' + '0'.repeat(safeDecimals));
  const whole = abs / base;
  const frac = abs % base;
  if (safeDecimals === 0 || frac === zero) {
    return `${negative ? '-' : ''}${whole.toString()}`;
  }
  const fracStr = frac.toString().padStart(safeDecimals, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${whole.toString()}.${fracStr}`;
}

export interface EVMDepositEvent {
  txHash: string;
  chainSlug: string;
  userWalletAddress: string;
  amountToken: string;
  tokenContract: string;
  tokenSymbol?: string;
  blockNumber: number;
  confirmed: boolean;
}

export class GeneralizedEVMListener {
  private chainConfigs: Map<string, EVMChainConfig> = new Map();
  private lastScannedBlockMap: Map<string, number> = new Map();

  constructor(configs: EVMChainConfig[] = []) {
    configs.forEach((c) => this.registerChain(c));
  }

  public registerChain(config: EVMChainConfig): void {
    if (config.enabled) {
      this.chainConfigs.set(config.id, config);
    }
  }

  public removeChain(chainId: string): void {
    this.chainConfigs.delete(chainId);
  }

  public getEnabledChains(): EVMChainConfig[] {
    return Array.from(this.chainConfigs.values());
  }

  /**
   * Perform a JSON-RPC POST against `config.rpcUrl` with automatic failover to
   * `config.rpcUrlFallback` and a 15s AbortSignal timeout.
   */
  private async rpcCallWithFallback(
    config: EVMChainConfig,
    payload: Record<string, unknown>
  ): Promise<any> {
    const urls = [config.rpcUrl, config.rpcUrlFallback].filter(
      (u): u is string => Boolean(u && u.trim())
    );
    if (urls.length === 0) {
      throw new Error(`[EVMListener] No RPC URL configured for chain ${config.id}`);
    }

    let lastError: Error | null = null;
    for (let i = 0; i < urls.length; i += 1) {
      const url = urls[i];
      const hasMore = i < urls.length - 1;
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(RPC_TIMEOUT_MS)
        });
        const text = await res.text();
        if (!res.ok) {
          lastError = new Error(`EVM RPC HTTP ${res.status}: ${text.slice(0, 150)}`);
          if (hasMore) {
            console.warn(
              `[EVMListener] HTTP ${res.status} on ${config.id} primary RPC, failing over to fallback...`
            );
            continue;
          }
          throw lastError;
        }

        let data: any;
        try {
          data = JSON.parse(text);
        } catch {
          lastError = new Error(`EVM RPC non-JSON response: ${text.slice(0, 150)}`);
          if (hasMore) continue;
          throw lastError;
        }

        // Fail over to secondary endpoint on rate-limiting JSON-RPC errors
        const isRateLimited =
          data?.error?.code === -32011 ||
          data?.error?.code === 429 ||
          String(data?.error?.message || '').toLowerCase().includes('requests limited') ||
          String(data?.error?.message || '').toLowerCase().includes('rate limit');
        if (isRateLimited && hasMore) {
          console.warn(
            `[EVMListener] Rate limited on ${config.id} primary RPC, failing over to fallback...`
          );
          continue;
        }

        return data;
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
        if (hasMore) {
          console.warn(
            `[EVMListener] RPC error on ${config.id} primary endpoint (${lastError.message}), failing over to fallback...`
          );
          continue;
        }
        throw lastError;
      }
    }

    throw lastError ?? new Error(`[EVMListener] All RPC endpoints failed for chain ${config.id}`);
  }

  public async pollChainForDeposits(chainId: string, watchedAddresses: string[]): Promise<EVMDepositEvent[]> {
    const config = this.chainConfigs.get(chainId);
    if (!config) {
      throw new Error(`Chain ${chainId} is not enabled or registered.`);
    }

    const events: EVMDepositEvent[] = [];
    const transferTopic = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';

    // Filter valid watched EVM addresses and map to 32-byte padded topic hex
    const paddedTopicToAddress = new Map<string, string>();
    for (const addr of watchedAddresses) {
      if (!addr || !/^0x[0-9a-fA-F]{40}$/.test(addr.trim())) {
        continue;
      }
      const cleanAddr = addr.trim().toLowerCase().slice(2).padStart(40, '0');
      const paddedTopic = `0x000000000000000000000000${cleanAddr}`;
      paddedTopicToAddress.set(paddedTopic.toLowerCase(), addr.trim());
    }

    const paddedTopics = Array.from(paddedTopicToAddress.keys());
    if (paddedTopics.length === 0) {
      return events;
    }

    // Batch paddedTopics into chunks of max 50 addresses so large user bases don't hit RPC topic limits
    const topicBatches: string[][] = [];
    for (let i = 0; i < paddedTopics.length; i += MAX_TOPICS_PER_BATCH) {
      topicBatches.push(paddedTopics.slice(i, i + MAX_TOPICS_PER_BATCH));
    }

    try {
      // 1. Fetch latest block number (with fallback + 15s timeout)
      const blockData = await this.rpcCallWithFallback(config, {
        jsonrpc: '2.0',
        method: 'eth_blockNumber',
        params: [],
        id: 1
      });
      if (blockData?.error) {
        console.warn(`[EVMListener] eth_blockNumber RPC error on ${chainId}:`, blockData.error);
        return events;
      }
      const latestBlock = blockData?.result ? parseInt(blockData.result, 16) : 0;
      if (!latestBlock || latestBlock <= 0) return events;

      // Monad RPC limits eth_getLogs to max 100 blocks per request and 25 requests/second
      const maxRange = 100;
      const lastScanned = this.lastScannedBlockMap.get(chainId);

      // Ensure lookback always exceeds confirmationThreshold + 5 so chains with
      // confirmationThreshold > 10 (e.g. 12 confirmations) never drop unconfirmed logs.
      const lookback = Math.max(10, (config.confirmationThreshold ?? 1) + 5);
      const defaultLookback = Math.max(500, lookback);
      const fromBlock = lastScanned
        ? Math.max(0, lastScanned - lookback)
        : Math.max(0, latestBlock - defaultLookback);
      const toBlock = latestBlock;

      // Build multi-token lookup map for all enabled deposit ERC-20 contracts on this EVM chain
      const tokenByContract = new Map<string, { symbol: string; decimals: number }>();
      if (Array.isArray(config.tokens) && config.tokens.length > 0) {
        for (const t of config.tokens) {
          if (t.enabled && t.depositsEnabled !== false && t.contractAddress) {
            tokenByContract.set(t.contractAddress.toLowerCase(), {
              symbol: t.symbol,
              decimals: t.decimals ?? 6
            });
          }
        }
      }
      if (tokenByContract.size === 0 && config.tokenContractAddress) {
        tokenByContract.set(config.tokenContractAddress.toLowerCase(), {
          symbol: config.tokenSymbol || 'USDC',
          decimals: config.tokenDecimals ?? 6
        });
      }
      const watchedContracts = Array.from(tokenByContract.keys());
      if (watchedContracts.length === 0) {
        return events;
      }
      const addressParam = watchedContracts.length === 1 ? watchedContracts[0] : watchedContracts;

      let allChunksSucceeded = true;
      let highestContiguousBlock: number | null = null;

      // Query RPC in 100-block chunks and 50-address topic batches with rate-limiting delay and backoff
      for (let chunkStart = fromBlock; chunkStart <= toBlock; chunkStart += maxRange) {
        const chunkEnd = Math.min(chunkStart + maxRange - 1, toBlock);
        const fromHex = '0x' + chunkStart.toString(16);
        const toHex = '0x' + chunkEnd.toString(16);
        let chunkSucceeded = true;

        for (const topicBatch of topicBatches) {
          const topic2Param = topicBatch.length === 1 ? topicBatch[0] : topicBatch;

          // Throttle chunk queries to stay safely under Monad's 25 req/sec ceiling (~12 req/sec)
          await new Promise((resolve) => setTimeout(resolve, 80));

          let logsData: any = null;
          let attempts = 0;
          const maxAttempts = 3;
          let batchSucceeded = false;

          while (attempts < maxAttempts) {
            attempts++;
            try {
              logsData = await this.rpcCallWithFallback(config, {
                jsonrpc: '2.0',
                method: 'eth_getLogs',
                params: [
                  {
                    address: addressParam,
                    topics: [transferTopic, null, topic2Param],
                    fromBlock: fromHex,
                    toBlock: toHex
                  }
                ],
                id: 2
              });

              const errMsg = String(logsData?.error?.message || '').toLowerCase();
              const isRateLimited =
                logsData?.error?.code === -32011 ||
                logsData?.error?.code === 429 ||
                errMsg.includes('requests limited') ||
                errMsg.includes('rate limit');

              if (isRateLimited) {
                const backoffMs = attempts * 750;
                await new Promise((resolve) => setTimeout(resolve, backoffMs));
                continue;
              }

              if (!logsData?.error && Array.isArray(logsData?.result)) {
                batchSucceeded = true;
              }
              break;
            } catch (fetchErr) {
              if (attempts >= maxAttempts) {
                console.warn(
                  `[EVMListener] eth_getLogs failed after ${maxAttempts} attempts (${fromHex}..${toHex}) on ${chainId}:`,
                  fetchErr instanceof Error ? fetchErr.message : fetchErr
                );
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 500 * attempts));
            }
          }

          if (!batchSucceeded) {
            if (logsData?.error) {
              console.warn(`[EVMListener] eth_getLogs RPC error (${fromHex}..${toHex}) on ${chainId}:`, logsData.error);
            }
            chunkSucceeded = false;
            allChunksSucceeded = false;
            continue;
          }

          const logs = logsData.result || [];
          for (const log of logs) {
            const recipientTopic = log?.topics?.[2]?.toLowerCase();
            if (!recipientTopic || recipientTopic.length < 66) {
              console.warn(
                `[EVMListener] Skipping Transfer log ${log?.transactionHash ?? 'unknown'} on ${config.id}: missing or malformed topic[2].`
              );
              continue;
            }
            if (!log?.transactionHash) {
              console.warn(`[EVMListener] Skipping Transfer log on ${config.id}: missing transactionHash.`);
              continue;
            }

            const logBlock = log.blockNumber ? parseInt(log.blockNumber, 16) : 0;
            const confirmations = latestBlock > 0 && logBlock > 0 ? latestBlock - logBlock : 0;
            const confirmed = confirmations >= (config.confirmationThreshold ?? 1);

            const rawAmount = BigInt(log.data || '0x0');
            const logContract = (log.address || config.tokenContractAddress || '').toLowerCase();
            const matchedToken = tokenByContract.get(logContract);
            const decimals = matchedToken?.decimals ?? config.tokenDecimals ?? 6;
            const tokenSymbol = matchedToken?.symbol ?? config.tokenSymbol ?? 'USDC';
            const amountToken = formatTokenUnits(rawAmount, decimals);

            const recipientAddress =
              paddedTopicToAddress.get(recipientTopic) || `0x${recipientTopic.slice(26)}`;

            events.push({
              txHash: log.transactionHash,
              chainSlug: config.id,
              userWalletAddress: recipientAddress,
              amountToken,
              tokenContract: log.address || config.tokenContractAddress,
              tokenSymbol,
              blockNumber: logBlock,
              confirmed
            });
          }
        }

        // Only advance contiguous watermark while every preceding chunk has succeeded
        if (chunkSucceeded && allChunksSucceeded) {
          highestContiguousBlock = chunkEnd;
        }
      }

      // Never advance lastScannedBlockMap past a failed chunk
      if (allChunksSucceeded) {
        this.lastScannedBlockMap.set(chainId, latestBlock);
      } else if (
        highestContiguousBlock !== null &&
        highestContiguousBlock > (lastScanned ?? 0)
      ) {
        this.lastScannedBlockMap.set(chainId, highestContiguousBlock);
        console.warn(
          `[EVMListener] Partial chunk failure on ${chainId}; watermark held at block ${highestContiguousBlock} (latest ${latestBlock}) so failed chunk retries next poll.`
        );
      } else {
        console.warn(
          `[EVMListener] Chunk failure on ${chainId}; keeping previous watermark ${lastScanned ?? 'unset'} so failed blocks retry next poll.`
        );
      }
    } catch (err) {
      console.warn(`EVM polling failed on chain ${chainId}:`, err);
    }

    return events;
  }
}

export { GeneralizedEVMListener as EVMListener };


