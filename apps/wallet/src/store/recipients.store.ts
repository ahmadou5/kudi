import { create } from 'zustand';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export interface BankRecipient {
  id: string;
  name: string;
  accountNumber: string;
  bankCode: string;
  bankName: string;
}

export interface CryptoRecipient {
  id: string;
  address: string;
  chain: string;
}

interface RecipientsState {
  ownerUserId: string | null;
  hydrated: boolean;
  recentBank: BankRecipient[];
  savedBank: BankRecipient[];
  savedCrypto: CryptoRecipient[];
  /** Address handed back from the QR scanner when it was opened in "pick" mode. */
  scannedAddress: string | null;
  hydrate: (userId: string) => Promise<void>;
  clear: () => void;
  purgeUser: (userId: string) => Promise<void>;
  addRecentBank: (recipient: Omit<BankRecipient, 'id'>) => void;
  saveBank: (recipient: Omit<BankRecipient, 'id'>) => void;
  removeSavedBank: (id: string) => void;
  saveCrypto: (recipient: Omit<CryptoRecipient, 'id'>) => void;
  removeSavedCrypto: (id: string) => void;
  setScannedAddress: (address: string | null) => void;
}

const MAX_RECENT_BANK = 15;
const MAX_SAVED_BANK = 20;
const MAX_SAVED_CRYPTO = 20;

const sanitizeKeyPart = (userId: string) => userId.replace(/[^a-zA-Z0-9._-]/g, '_');
const recentBankKey = (userId: string) => `kudi_recent_bank_${sanitizeKeyPart(userId)}`;
const savedBankKey = (userId: string) => `kudi_saved_bank_${sanitizeKeyPart(userId)}`;
const savedCryptoKey = (userId: string) => `kudi_saved_crypto_${sanitizeKeyPart(userId)}`;

const bankKey = (r: Pick<BankRecipient, 'accountNumber' | 'bankCode'>) => `${r.bankCode}:${r.accountNumber}`;

const isPlaceholderName = (name?: string | null) =>
  !name ||
  !name.trim() ||
  /\bverified\s+(account|recipient|user)\b/i.test(name.trim());

const readItem = async (key: string): Promise<string | null> => {
  try {
    if (Platform.OS === 'web') {
      return typeof window !== 'undefined' ? localStorage.getItem(key) : null;
    }
    return await SecureStore.getItemAsync(key);
  } catch (err) {
    console.warn(`[RecipientsStore] Read error for ${key}:`, err);
    return null;
  }
};

const writeItem = async (key: string, value: string): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') localStorage.setItem(key, value);
      return;
    }
    await SecureStore.setItemAsync(key, value);
  } catch (err) {
    console.warn(`[RecipientsStore] Write error for ${key}:`, err);
  }
};

const removeItem = async (key: string): Promise<void> => {
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') localStorage.removeItem(key);
      return;
    }
    await SecureStore.deleteItemAsync(key);
  } catch (err) {
    console.warn(`[RecipientsStore] Delete error for ${key}:`, err);
  }
};

function parseBankList(raw: string | null): BankRecipient[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is BankRecipient =>
        r &&
        typeof r.accountNumber === 'string' &&
        typeof r.bankCode === 'string' &&
        typeof r.bankName === 'string' &&
        typeof r.name === 'string' &&
        !isPlaceholderName(r.name)
    );
  } catch {
    return [];
  }
}

function parseCryptoList(raw: string | null): CryptoRecipient[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (r): r is CryptoRecipient =>
        r && typeof r.address === 'string' && typeof r.chain === 'string'
    );
  } catch {
    return [];
  }
}

/**
 * Persists a JSON array while keeping each SecureStore entry under 1900 bytes
 * (iOS/Android SecureStore has a 2048-byte per-key ceiling).
 */
async function writeCappedList<T>(key: string, items: T[]): Promise<void> {
  const trimmed = [...items];
  let serialized = JSON.stringify(trimmed);
  while (serialized.length > 1900 && trimmed.length > 1) {
    trimmed.pop();
    serialized = JSON.stringify(trimmed);
  }
  await writeItem(key, serialized);
}

/**
 * Per-user persisted recipient book for NGN and on-chain send flows.
 */
export const useRecipientsStore = create<RecipientsState>()((set, get) => ({
  ownerUserId: null,
  hydrated: false,
  recentBank: [],
  savedBank: [],
  savedCrypto: [],
  scannedAddress: null,

  hydrate: async (userId: string) => {
    if (!userId) return;
    const [rawRecent, rawSavedBank, rawSavedCrypto] = await Promise.all([
      readItem(recentBankKey(userId)),
      readItem(savedBankKey(userId)),
      readItem(savedCryptoKey(userId)),
    ]);

    set({
      ownerUserId: userId,
      hydrated: true,
      recentBank: parseBankList(rawRecent),
      savedBank: parseBankList(rawSavedBank),
      savedCrypto: parseCryptoList(rawSavedCrypto),
    });
  },

  clear: () =>
    set({
      ownerUserId: null,
      hydrated: false,
      recentBank: [],
      savedBank: [],
      savedCrypto: [],
      scannedAddress: null,
    }),

  purgeUser: async (userId: string) => {
    if (userId) {
      await Promise.all([
        removeItem(recentBankKey(userId)),
        removeItem(savedBankKey(userId)),
        removeItem(savedCryptoKey(userId)),
      ]);
    }
    get().clear();
  },

  addRecentBank: (recipient) => {
    if (isPlaceholderName(recipient.name)) return;
    const userId = get().ownerUserId;
    set((state) => {
      const rest = state.recentBank.filter((r) => bankKey(r) !== bankKey(recipient));
      const next = [{ ...recipient, id: bankKey(recipient) }, ...rest].slice(0, MAX_RECENT_BANK);
      if (userId) void writeCappedList(recentBankKey(userId), next);
      return { recentBank: next };
    });
  },

  saveBank: (recipient) => {
    if (isPlaceholderName(recipient.name)) return;
    const userId = get().ownerUserId;
    set((state) => {
      if (state.savedBank.some((r) => bankKey(r) === bankKey(recipient))) return state;
      const next = [{ ...recipient, id: bankKey(recipient) }, ...state.savedBank].slice(0, MAX_SAVED_BANK);
      if (userId) void writeCappedList(savedBankKey(userId), next);
      return { savedBank: next };
    });
  },

  removeSavedBank: (id) => {
    const userId = get().ownerUserId;
    set((state) => {
      const next = state.savedBank.filter((r) => r.id !== id);
      if (userId) void writeCappedList(savedBankKey(userId), next);
      return { savedBank: next };
    });
  },

  saveCrypto: (recipient) => {
    const userId = get().ownerUserId;
    set((state) => {
      const id = `${recipient.chain}:${recipient.address}`;
      if (state.savedCrypto.some((r) => r.id === id)) return state;
      const next = [{ ...recipient, id }, ...state.savedCrypto].slice(0, MAX_SAVED_CRYPTO);
      if (userId) void writeCappedList(savedCryptoKey(userId), next);
      return { savedCrypto: next };
    });
  },

  removeSavedCrypto: (id) => {
    const userId = get().ownerUserId;
    set((state) => {
      const next = state.savedCrypto.filter((r) => r.id !== id);
      if (userId) void writeCappedList(savedCryptoKey(userId), next);
      return { savedCrypto: next };
    });
  },

  setScannedAddress: (scannedAddress) => set({ scannedAddress }),
}));
