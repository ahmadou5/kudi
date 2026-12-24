/**
 * addressValidator.ts
 *
 * Validates cryptocurrency addresses by format ONLY — no network calls.
 * This runs synchronously before any balance debit to prevent sending
 * funds to a garbage address.
 */

/**
 * Validates a Solana address (base58, 32–44 chars, valid base58 charset).
 */
export function validateSolanaAddress(address: string): boolean {
  if (!address || typeof address !== 'string') return false;
  // Solana addresses are base58-encoded 32-byte public keys (32–44 chars)
  const base58Regex = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
  return base58Regex.test(address.trim());
}

/**
 * Validates an EVM address (0x-prefixed, 40 hex chars = 20 bytes).
 */
export function validateEVMAddress(address: string): boolean {
  if (!address || typeof address !== 'string') return false;
  return /^0x[0-9a-fA-F]{40}$/.test(address.trim());
}

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function crc16XModem(bytes: Uint8Array): number {
  let crc = 0x0000;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

function decodeBase32(input: string): Uint8Array | null {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(input[i]);
    if (idx < 0) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

/**
 * Validates a Stellar public key (StrKey Ed25519: 56 chars starting with 'G',
 * version byte 6 << 3 = 0x30, 32-byte payload, valid CRC16-XModem checksum).
 */
export function validateStellarAddress(address: string): boolean {
  if (!address || typeof address !== 'string') return false;
  const trimmed = address.trim();
  if (!/^G[A-Z2-7]{55}$/.test(trimmed)) return false;
  const decoded = decodeBase32(trimmed);
  if (!decoded || decoded.length !== 35) return false;
  if (decoded[0] !== (6 << 3)) return false;
  const payload = decoded.slice(0, 33);
  const expected = crc16XModem(payload);
  const actual = decoded[33] | (decoded[34] << 8);
  return expected === actual;
}

/**
 * Validates a crypto address for the given chain slug.
 * Returns true if the address is structurally valid for that chain.
 */
export function validateCryptoAddress(address: string, chain: string): boolean {
  if (!chain || typeof chain !== 'string') return false;
  const normalizedChain = chain.trim().toLowerCase();
  if (!normalizedChain) return false;
  if (
    normalizedChain === 'solana' ||
    normalizedChain.startsWith('solana-') ||
    normalizedChain.startsWith('solana_')
  ) {
    return validateSolanaAddress(address);
  }
  if (
    normalizedChain === 'stellar' ||
    normalizedChain.startsWith('stellar-') ||
    normalizedChain.startsWith('stellar_')
  ) {
    return validateStellarAddress(address);
  }
  // All other configured chains (monad, monad-testnet, base, polygon, arbitrum, optimism, ethereum, evm, etc.) are EVM
  return validateEVMAddress(address);
}

/**
 * Alias for validateCryptoAddress — canonical chain-aware address validator
 * consumed by @kudi/provider-crypto and downstream services.
 */
export function validateChainAddress(address: string, chain: string): boolean {
  return validateCryptoAddress(address, chain);
}
