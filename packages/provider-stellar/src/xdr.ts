import crypto from 'crypto';

/**
 * Pure-TypeScript Stellar Protocol 20+ XDR & StrKey utilities.
 *
 * Implements:
 * - StrKey Ed25519 public key decode/encode with CRC16-XModem checksum
 * - Asset XDR (native, credit_alphanum4, credit_alphanum12)
 * - Operations: CreateAccount (0), Payment (1), ChangeTrust (6),
 *   BeginSponsoringFutureReserves (16), EndSponsoringFutureReserves (17)
 * - Transaction (ENVELOPE_TYPE_TX = 2) & FeeBumpTransaction (ENVELOPE_TYPE_TX_FEE_BUMP = 5)
 * - Network-bound SHA-256 transaction hash & DecoratedSignature attachment
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const VERSION_BYTE_ED25519_PUBLIC_KEY = 6 << 3; // 0x30 -> 'G'

export const ENVELOPE_TYPE_TX = 2;
export const ENVELOPE_TYPE_TX_FEE_BUMP = 5;

const KEY_TYPE_ED25519 = 0;
const ASSET_TYPE_NATIVE = 0;
const ASSET_TYPE_CREDIT_ALPHANUM4 = 1;
const ASSET_TYPE_CREDIT_ALPHANUM12 = 2;

const OP_CREATE_ACCOUNT = 0;
const OP_PAYMENT = 1;
const OP_CHANGE_TRUST = 6;
const OP_BEGIN_SPONSORING_FUTURE_RESERVES = 16;
const OP_END_SPONSORING_FUTURE_RESERVES = 17;

const MAX_INT64 = BigInt('9223372036854775807');

export interface StellarAssetSpec {
  code: string;
  issuer?: string;
}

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

function decodeBase32(input: string): Buffer | null {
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
  return Buffer.from(out);
}

/**
 * Decode a Stellar StrKey Ed25519 public key (G...) into its raw 32-byte key.
 * Throws if format, version byte, or CRC16-XModem checksum is invalid.
 */
export function decodeStrKeyPublicKey(address: string): Buffer {
  const trimmed = (address || '').trim();
  if (!/^G[A-Z2-7]{55}$/.test(trimmed)) {
    throw new Error(`Invalid Stellar public key format: ${trimmed.slice(0, 10)}...`);
  }
  const decoded = decodeBase32(trimmed);
  if (!decoded || decoded.length !== 35) {
    throw new Error('Invalid Stellar StrKey length');
  }
  if (decoded[0] !== VERSION_BYTE_ED25519_PUBLIC_KEY) {
    throw new Error('Invalid Stellar StrKey version byte (expected Ed25519 public key)');
  }
  const payload = decoded.subarray(0, 33);
  const expected = crc16XModem(payload);
  const actual = decoded[33] | (decoded[34] << 8);
  if (expected !== actual) {
    throw new Error('Invalid Stellar StrKey checksum');
  }
  return Buffer.from(decoded.subarray(1, 33));
}

export function isValidStellarPublicKey(address: string | undefined | null): address is string {
  if (!address || typeof address !== 'string') return false;
  try {
    decodeStrKeyPublicKey(address);
    return true;
  } catch {
    return false;
  }
}

/** Convert a decimal token amount string (up to 7 fractional digits) into Stellar stroops (10^7). */
export function toStroops(amount: string | number): bigint {
  const str = typeof amount === 'number' ? amount.toFixed(7) : String(amount).trim();
  if (!/^\d+(\.\d+)?$/.test(str)) {
    throw new Error(`Invalid Stellar amount: ${str}`);
  }
  const [whole, frac = ''] = str.split('.');
  const paddedFrac = (frac + '0000000').slice(0, 7);
  return BigInt(whole) * BigInt(10_000_000) + BigInt(paddedFrac);
}

function writeInt32(val: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeInt32BE(val, 0);
  return buf;
}

function writeUint32(val: number): Buffer {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(val >>> 0, 0);
  return buf;
}

function writeInt64(val: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigInt64BE(val, 0);
  return buf;
}

function writeUint64(val: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(val, 0);
  return buf;
}

function writeAccountId(address: string): Buffer {
  const raw = decodeStrKeyPublicKey(address);
  return Buffer.concat([writeInt32(KEY_TYPE_ED25519), raw]);
}

/** MuxedAccount for a standard G... Ed25519 account has identical XDR to AccountID. */
function writeMuxedAccount(address: string): Buffer {
  return writeAccountId(address);
}

function writeAsset(asset: StellarAssetSpec): Buffer {
  const code = asset.code.trim().toUpperCase();
  if (code === 'XLM' || !asset.issuer) {
    return writeInt32(ASSET_TYPE_NATIVE);
  }
  if (code.length >= 1 && code.length <= 4) {
    const codeBuf = Buffer.alloc(4, 0);
    codeBuf.write(code, 0, 'ascii');
    return Buffer.concat([writeInt32(ASSET_TYPE_CREDIT_ALPHANUM4), codeBuf, writeAccountId(asset.issuer)]);
  }
  if (code.length >= 5 && code.length <= 12) {
    const codeBuf = Buffer.alloc(12, 0);
    codeBuf.write(code, 0, 'ascii');
    return Buffer.concat([writeInt32(ASSET_TYPE_CREDIT_ALPHANUM12), codeBuf, writeAccountId(asset.issuer)]);
  }
  throw new Error(`Invalid Stellar asset code length: ${code}`);
}

function writeOperation(body: Buffer, sourceAccount?: string): Buffer {
  const sourceFlag = sourceAccount
    ? Buffer.concat([writeInt32(1), writeMuxedAccount(sourceAccount)])
    : writeInt32(0);
  return Buffer.concat([sourceFlag, body]);
}

export function encodeCreateAccountOp(destination: string, startingBalanceXlm: string, sourceAccount?: string): Buffer {
  const body = Buffer.concat([
    writeInt32(OP_CREATE_ACCOUNT),
    writeAccountId(destination),
    writeInt64(toStroops(startingBalanceXlm))
  ]);
  return writeOperation(body, sourceAccount);
}

export function encodePaymentOp(
  destination: string,
  asset: StellarAssetSpec,
  amount: string,
  sourceAccount?: string
): Buffer {
  const body = Buffer.concat([
    writeInt32(OP_PAYMENT),
    writeMuxedAccount(destination),
    writeAsset(asset),
    writeInt64(toStroops(amount))
  ]);
  return writeOperation(body, sourceAccount);
}

export function encodeChangeTrustOp(asset: StellarAssetSpec, limit?: string, sourceAccount?: string): Buffer {
  const limitStroops = limit ? toStroops(limit) : MAX_INT64;
  const body = Buffer.concat([
    writeInt32(OP_CHANGE_TRUST),
    writeAsset(asset),
    writeInt64(limitStroops)
  ]);
  return writeOperation(body, sourceAccount);
}

export function encodeBeginSponsoringFutureReservesOp(sponsoredId: string, sourceAccount?: string): Buffer {
  const body = Buffer.concat([
    writeInt32(OP_BEGIN_SPONSORING_FUTURE_RESERVES),
    writeAccountId(sponsoredId)
  ]);
  return writeOperation(body, sourceAccount);
}

export function encodeEndSponsoringFutureReservesOp(sourceAccount?: string): Buffer {
  const body = writeInt32(OP_END_SPONSORING_FUTURE_RESERVES);
  return writeOperation(body, sourceAccount);
}

export interface BuildTransactionOptions {
  sourceAccount: string;
  sequenceNumber: bigint;
  feeStroops: number;
  operations: Buffer[];
  timeoutSeconds?: number;
}

/** Encode a Stellar Transaction (v1) XDR buffer (without envelope wrapper). */
export function encodeTransactionV1(opts: BuildTransactionOptions): Buffer {
  const maxTime = opts.timeoutSeconds
    ? BigInt(Math.floor(Date.now() / 1000) + opts.timeoutSeconds)
    : BigInt(0);

  // Preconditions: PRECOND_TIME (1) with minTime=0, maxTime
  const cond = maxTime > BigInt(0)
    ? Buffer.concat([writeInt32(1), writeUint64(BigInt(0)), writeUint64(maxTime)])
    : writeInt32(0); // PRECOND_NONE

  const memo = writeInt32(0); // MEMO_NONE
  const opsHeader = writeUint32(opts.operations.length);
  const ext = writeInt32(0); // ext v0

  return Buffer.concat([
    writeMuxedAccount(opts.sourceAccount),
    writeUint32(opts.feeStroops),
    writeInt64(opts.sequenceNumber),
    cond,
    memo,
    opsHeader,
    ...opts.operations,
    ext
  ]);
}

/** Compute the 32-byte SHA-256 signing hash for a Stellar Transaction or FeeBumpTransaction. */
export function computeTransactionHash(
  txXdr: Buffer,
  networkPassphrase: string,
  envelopeType: typeof ENVELOPE_TYPE_TX | typeof ENVELOPE_TYPE_TX_FEE_BUMP = ENVELOPE_TYPE_TX
): Buffer {
  const networkId = crypto.createHash('sha256').update(networkPassphrase, 'utf8').digest();
  return crypto
    .createHash('sha256')
    .update(Buffer.concat([networkId, writeInt32(envelopeType), txXdr]))
    .digest();
}

export interface DecoratedSignatureInput {
  signerPublicKey: string;
  signatureBytes: Buffer; // 64-byte Ed25519 signature
}

function encodeDecoratedSignature(sig: DecoratedSignatureInput): Buffer {
  const pubkeyBytes = decodeStrKeyPublicKey(sig.signerPublicKey);
  const hint = pubkeyBytes.subarray(28, 32); // last 4 bytes of Ed25519 pubkey
  return Buffer.concat([hint, writeUint32(sig.signatureBytes.length), sig.signatureBytes]);
}

/** Wrap a Transaction (v1) XDR + signatures into a TransactionEnvelope (ENVELOPE_TYPE_TX = 2). */
export function encodeTransactionEnvelopeV1(txXdr: Buffer, signatures: DecoratedSignatureInput[] = []): Buffer {
  const sigBufs = signatures.map(encodeDecoratedSignature);
  return Buffer.concat([
    writeInt32(ENVELOPE_TYPE_TX),
    txXdr,
    writeUint32(sigBufs.length),
    ...sigBufs
  ]);
}

/**
 * Encode a FeeBumpTransaction XDR (without outer envelope wrapper).
 * `signedInnerEnvelopeXdr` MUST be a valid ENVELOPE_TYPE_TX (2) envelope buffer.
 */
export function encodeFeeBumpTransaction(
  feeSource: string,
  feeStroops: bigint,
  signedInnerEnvelopeXdr: Buffer
): Buffer {
  return Buffer.concat([
    writeMuxedAccount(feeSource),
    writeInt64(feeStroops),
    signedInnerEnvelopeXdr, // starts with ENVELOPE_TYPE_TX (2) + tx + signatures
    writeInt32(0) // ext v0
  ]);
}

/** Wrap a FeeBumpTransaction XDR + sponsor signatures into a FeeBumpTransactionEnvelope (ENVELOPE_TYPE_TX_FEE_BUMP = 5). */
export function encodeFeeBumpEnvelope(
  feeBumpTxXdr: Buffer,
  signatures: DecoratedSignatureInput[] = []
): Buffer {
  const sigBufs = signatures.map(encodeDecoratedSignature);
  return Buffer.concat([
    writeInt32(ENVELOPE_TYPE_TX_FEE_BUMP),
    feeBumpTxXdr,
    writeUint32(sigBufs.length),
    ...sigBufs
  ]);
}

