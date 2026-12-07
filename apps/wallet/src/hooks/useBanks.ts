import { useEffect, useState } from 'react';
import { sdk } from '../lib/sdk';
import {
  NIGERIAN_BANKS,
  NIGERIAN_BANKS_API_URL,
  normalizeNigerianBank,
} from '../constants/banks';
import type { BankItem } from '../components/wallet/BankPickerModal';
import { BANK_SLUGS_MAP } from '../components/wallet/BankPickerModal';

// Session cache for live https://nigerianbanks.xyz/ directory
let cachedDirectory: BankItem[] | null = null;

async function fetchNigerianBanksDirectory(): Promise<BankItem[]> {
  if (cachedDirectory) return cachedDirectory;
  try {
    const resp = await fetch(NIGERIAN_BANKS_API_URL);
    if (!resp.ok) return NIGERIAN_BANKS;
    const json = await resp.json();
    if (Array.isArray(json) && json.length > 0) {
      cachedDirectory = json
        .filter((b: any) => b && typeof b.code === 'string' && typeof b.name === 'string')
        .map((b: any) =>
          normalizeNigerianBank({
            name: b.name,
            slug: b.slug || '',
            code: b.code,
            ussd: b.ussd || '',
            logo: b.logo || '',
          })
        );
      return cachedDirectory;
    }
  } catch {
    // Offline or unreachable — fall back cleanly to bundled dataset
  }
  return NIGERIAN_BANKS;
}

/**
 * Fetches the bank list from the active payment provider via the API AND
 * enriches every entry with exact `slug`, `logo`, and `ussd` from
 * https://nigerianbanks.xyz/ (with full bundled offline fallback).
 */
export function useBanks() {
  const [banks, setBanks] = useState<BankItem[]>(cachedDirectory ?? NIGERIAN_BANKS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const fetchBanks = async () => {
      setLoading(true);
      setError(null);
      try {
        const [directory, apiRes] = await Promise.all([
          fetchNigerianBanksDirectory(),
          sdk.getSupportedBanks().catch(() => null),
        ]);
        if (cancelled) return;

        const normalizeName = (s: string) =>
          s
            .toLowerCase()
            .replace(/\b(plc|ltd|limited|nigeria|bank|microfinance|mfb|digital|services)\b/g, '')
            .replace(/[^a-z0-9]/g, '');

        const dirByCode = new Map(directory.map((b) => [b.code, b]));
        const dirByName = new Map(
          directory
            .map((b) => [normalizeName(b.name), b] as const)
            .filter(([key]) => key.length >= 3)
        );
        const raw: Array<{ code: string; name: string }> = apiRes?.data?.banks ?? [];

        if (raw.length > 0) {
          const matchedDirCodes = new Set<string>();
          const merged: BankItem[] = raw.map((apiBank) => {
            const match = dirByCode.get(apiBank.code) || dirByName.get(normalizeName(apiBank.name));
            if (match) {
              matchedDirCodes.add(match.code);
              return {
                ...match,
                // Always keep the active provider's bank code so resolution & payouts match it
                code: apiBank.code,
              };
            }
            const slug = (BANK_SLUGS_MAP as Record<string, string>)[apiBank.code] ?? null;
            return {
              code: apiBank.code,
              name: apiBank.name,
              fullName: apiBank.name,
              slug,
              logo: slug ? `https://nigerianbanks.xyz/logo/${slug}.png` : null,
            };
          });

          const mergedCodes = new Set(merged.map((b) => b.code));
          directory.forEach((b) => {
            if (!mergedCodes.has(b.code) && !matchedDirCodes.has(b.code)) {
              merged.push(b);
            }
          });

          setBanks(merged);
        } else {
          setBanks(directory);
        }
      } catch (err: any) {
        if (cancelled) return;
        setError(err?.message ?? 'Failed to load banks');
        setBanks(cachedDirectory ?? NIGERIAN_BANKS);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void fetchBanks();
    return () => {
      cancelled = true;
    };
  }, []);

  return { banks, loading, error };
}
