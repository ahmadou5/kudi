/**
 * provider-crypto - Chain-specific crypto helpers
 *
 * Pure validation and normalization helpers that run without network calls.
 * Framework-agnostic, no blockchain dependencies — usable by any chain provider.
 * Address validation delegates directly to @kudi/chains-core so Solana, Stellar,
 * and all EVM chain slugs share a single authoritative validator.
 */

import {
  validateSolanaAddress,
  validateEVMAddress,
  validateStellarAddress,
  validateChainAddress
} from '@kudi/chains-core';

export {
  validateSolanaAddress,
  validateEVMAddress,
  validateStellarAddress,
  validateChainAddress
};

export function validateCryptoAddress(address: string, chain: string): boolean {
  return validateChainAddress(address, chain);
}

export function normalizeDecimalAmount(amount: string | number, decimals: number): string {
  const numericAmount = typeof amount === 'number' ? amount : Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount < 0) return '0';
  const formatted = numericAmount.toFixed(decimals);
  return formatted;
}

export function formatUSDC(amount: string | number): string {
  return normalizeDecimalAmount(amount, 6);
}
