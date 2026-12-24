const DEFAULT_SITE_URL = 'https://usekudi.fun';
const DEFAULT_API_URL = 'https://api.usekudi.fun';

function normalizeHttpUrl(raw: string | undefined, fallback: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    // Ignore malformed environment URLs and fall back to default
  }
  return fallback;
}

export const SITE_URL = normalizeHttpUrl(process.env.NEXT_PUBLIC_SITE_URL, DEFAULT_SITE_URL);
export const API_BASE_URL = normalizeHttpUrl(process.env.NEXT_PUBLIC_API_URL, DEFAULT_API_URL);
