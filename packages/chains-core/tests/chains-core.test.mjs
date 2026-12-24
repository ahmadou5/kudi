import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateSolanaAddress,
  validateEVMAddress,
  validateStellarAddress,
  validateCryptoAddress,
  validateChainAddress
} from '../dist/index.js';

test('chains-core: validates Solana addresses accurately', () => {
  const validSolana = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
  const invalidSolana = '0x1234567890123456789012345678901234567890';
  
  assert.equal(validateSolanaAddress(validSolana), true);
  assert.equal(validateSolanaAddress(invalidSolana), false);
  assert.equal(validateSolanaAddress(''), false);
  assert.equal(validateChainAddress(validSolana, 'solana'), true);
  assert.equal(validateChainAddress(validSolana, 'solana-devnet'), true);
});

test('chains-core: validates EVM / Monad addresses accurately', () => {
  const validEVM = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';
  const invalidEVM = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU';
  
  assert.equal(validateEVMAddress(validEVM), true);
  assert.equal(validateEVMAddress(invalidEVM), false);
  assert.equal(validateCryptoAddress(validEVM, 'monad'), true);
  assert.equal(validateCryptoAddress(validEVM, 'ethereum'), true);
  assert.equal(validateChainAddress(validEVM, 'base'), true);
  assert.equal(validateChainAddress(validEVM, 'polygon'), true);
  assert.equal(validateChainAddress(validEVM, 'arbitrum'), true);
});

test('chains-core: validates Stellar StrKey addresses with CRC16-XModem checksum', () => {
  const validStellar = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN';
  const badChecksumStellar = 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVM';
  const evmAddr = '0x71C7656EC7ab88b098defB751B7401B5f6d8976F';

  assert.equal(validateStellarAddress(validStellar), true);
  assert.equal(validateStellarAddress(badChecksumStellar), false);
  assert.equal(validateStellarAddress(evmAddr), false);
  assert.equal(validateChainAddress(validStellar, 'stellar'), true);
  assert.equal(validateChainAddress(validStellar, 'stellar-testnet'), true);
  assert.equal(validateChainAddress(evmAddr, 'stellar'), false);
});
