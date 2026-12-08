import React, { useMemo, useState, useEffect, useCallback } from 'react';
import {
  FlatList,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as SecureStore from 'expo-secure-store';
import { ArrowLeft, Check, ChevronRight, Clock, Search, Sparkles, X } from 'lucide-react-native';
import Svg, { Circle, Path, Polygon, Rect, Text as SvgText } from 'react-native-svg';
import { useAppPalette, hexToRgba } from '../../lib/theme';
import { Typography } from '../../constants/typography';
import { Spacing } from '../../constants/spacing';
import { PHONE_NUMBER_BANK_CODES } from '../../constants/banks';
import { useRecipientsStore } from '../../store/recipients.store';
import { haptics } from '../../lib/haptics';
import { AnimatedSkeleton } from '../ui/AnimatedSkeleton';

export type BankItem = {
  name: string;
  fullName?: string | null;
  code: string;
  slug?: string | null;
  logo?: string | null;
  ussd?: string | null;
  logoKey?: string | null;
};

type BankPickerModalProps = {
  visible: boolean;
  onClose: () => void;
  onSelect: (bank: BankItem) => void;
  selectedBankCode?: string;
  banks: BankItem[];
  banksLoading?: boolean;
  /** Optional 10-digit account number already typed by the user, used for smart phone-bank suggestions. */
  accountNumber?: string;
  /** Kept for backwards-compatibility with older callers. */
  scrollable?: boolean;
};

const RECENT_BANKS_STORAGE_KEY = 'kudi_recent_bank_codes_v1';
const MAX_RECENT_BANKS = 6;

/** Most frequently used Nigerian banks & fintechs shown in the Suggested 3x3 grid. */
const POPULAR_BANK_CODES = [
  '999992', // OPay
  '999991', // PalmPay
  '50515',  // Moniepoint MFB
  '058',    // GTBank
  '044',    // Access Bank
  '057',    // Zenith Bank
  '50211',  // Kuda Bank
  '011',    // First Bank
  '033',    // UBA
];

/** Brand colors & monograms for authentic fallback badges when nigerianbanks.xyz CDN is offline. */
const BANK_BRAND_META: Record<string, { bg: string; fg: string; badge: string }> = {
  '999992': { bg: '#1DCF9F', fg: '#0B132B', badge: 'OPay' },    // OPay
  '999991': { bg: '#6E34FF', fg: '#FFFFFF', badge: 'Palm' },    // PalmPay
  '50515': { bg: '#0361F0', fg: '#FFFFFF', badge: 'MP' },      // Moniepoint
  '50211': { bg: '#40196D', fg: '#FFFFFF', badge: 'K.' },      // Kuda
  '058': { bg: '#DD4F05', fg: '#FFFFFF', badge: 'GTB' },     // GTBank
  '044': { bg: '#FF6B00', fg: '#FFFFFF', badge: 'ACC' },     // Access
  '063': { bg: '#FF6B00', fg: '#FFFFFF', badge: 'ACC' },     // Access Diamond
  '057': { bg: '#E30613', fg: '#FFFFFF', badge: 'ZEN' },     // Zenith
  '011': { bg: '#003B65', fg: '#FFFFFF', badge: 'FBN' },     // First Bank
  '033': { bg: '#D91E2A', fg: '#FFFFFF', badge: 'UBA' },     // UBA
  '070': { bg: '#008751', fg: '#FFFFFF', badge: 'FID' },     // Fidelity
  '221': { bg: '#0033A1', fg: '#FFFFFF', badge: 'STB' },     // Stanbic IBTC
  '035': { bg: '#9A0065', fg: '#FFFFFF', badge: 'WEM' },     // Wema
  '214': { bg: '#5C2D91', fg: '#FFFFFF', badge: 'FCMB' },    // FCMB
  '232': { bg: '#D71920', fg: '#FFFFFF', badge: 'STR' },     // Sterling
  '032': { bg: '#009EE0', fg: '#FFFFFF', badge: 'UBN' },     // Union
  '050': { bg: '#005B82', fg: '#FFFFFF', badge: 'ECO' },     // Ecobank
  '076': { bg: '#6D2077', fg: '#FFFFFF', badge: 'POL' },     // Polaris
  '082': { bg: '#004A99', fg: '#FFFFFF', badge: 'KEY' },     // Keystone
  '101': { bg: '#FDB913', fg: '#0B132B', badge: 'PRV' },     // Providus
  '023': { bg: '#003B70', fg: '#FFFFFF', badge: 'CITI' },    // Citibank
  '068': { bg: '#0072AA', fg: '#FFFFFF', badge: 'SCB' },     // Standard Chartered
  '215': { bg: '#1B5E20', fg: '#FFFFFF', badge: 'UNI' },     // Unity Bank
  '301': { bg: '#006837', fg: '#FFFFFF', badge: 'JAIZ' },    // Jaiz Bank
  '302': { bg: '#C8102E', fg: '#FFFFFF', badge: 'TAJ' },     // TAJBank
  '304': { bg: '#00A9CE', fg: '#FFFFFF', badge: 'LOT' },     // Lotus Bank
  '100': { bg: '#00529B', fg: '#FFFFFF', badge: 'SUN' },     // SunTrust
  '305': { bg: '#008080', fg: '#FFFFFF', badge: 'OPT' },     // Optimus
  '307': { bg: '#E31837', fg: '#FFFFFF', badge: 'GLB' },     // Globus
  '315': { bg: '#B71C1C', fg: '#FFFFFF', badge: 'PTB' },     // PremiumTrust
  '318': { bg: '#1A237E', fg: '#FFFFFF', badge: 'TTB' },     // Titan Trust
  '120001': { bg: '#006838', fg: '#FFFFFF', badge: '9PSB' },    // 9PSB
  '50126': { bg: '#3B28CC', fg: '#FFFFFF', badge: 'CBN' },     // Carbon
  '50162': { bg: '#00A859', fg: '#FFFFFF', badge: 'FM' },      // FairMoney
  '50304': { bg: '#0F766E', fg: '#FFFFFF', badge: 'VFD' },     // VFD MFB
  '50767': { bg: '#111827', fg: '#FFFFFF', badge: 'RVN' },     // Raven Bank
  '50800': { bg: '#2563EB', fg: '#FFFFFF', badge: 'BNK' },     // Bankly MFB
  '090270': { bg: '#0284C7', fg: '#FFFFFF', badge: 'AB' },      // AB MFB
  '090366': { bg: '#1E3A8A', fg: '#FFFFFF', badge: 'PRX' },     // Parallex
  '090290': { bg: '#059669', fg: '#FFFFFF', badge: 'CWR' },     // Cowry Asset
  '090616': { bg: '#F16522', fg: '#FFFFFF', badge: 'PAGA' },    // Paga
};

const BANK_PALETTE = [
  '#0A84FF', '#30D158', '#FF9F0A', '#FF375F', '#BF5AF2',
  '#32ADE6', '#FF6961', '#5AC8FA', '#AC8E68', '#34C759',
];

function bankInitialColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return BANK_PALETTE[Math.abs(hash) % BANK_PALETTE.length];
}

function shortBankLabel(name: string): string {
  return name
    .replace(/\s*\(.*?\)\s*/g, ' ')
    .replace(/\s*(Digital Services|Microfinance Bank|MFB|Nigeria|Plc|Limited)\s*$/i, '')
    .replace(/\s+Bank$/i, '')
    .replace(/\s*\/.*$/, '')
    .trim();
}

function getBankSlug(bank: BankItem): string {
  if (bank.slug) return bank.slug;
  if (BANK_SLUGS_MAP[bank.code]) return BANK_SLUGS_MAP[bank.code];
  return bank.name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

async function loadStoredRecentCodes(): Promise<string[]> {
  try {
    const raw =
      Platform.OS === 'web'
        ? typeof window !== 'undefined'
          ? window.localStorage.getItem(RECENT_BANKS_STORAGE_KEY)
          : null
        : await SecureStore.getItemAsync(RECENT_BANKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((c): c is string => typeof c === 'string') : [];
  } catch {
    return [];
  }
}

async function saveStoredRecentCodes(codes: string[]): Promise<void> {
  try {
    const payload = JSON.stringify(codes.slice(0, MAX_RECENT_BANKS));
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(RECENT_BANKS_STORAGE_KEY, payload);
      }
      return;
    }
    await SecureStore.setItemAsync(RECENT_BANKS_STORAGE_KEY, payload);
  } catch {
    // Ignore storage write errors
  }
}

function BankVectorMark({
  name,
  bankCode,
  size = 40,
}: {
  name: string;
  bankCode?: string | null;
  size?: number;
}) {
  const code = bankCode?.trim() || '';
  const brand = code ? BANK_BRAND_META[code] : undefined;
  const bg = brand?.bg || bankInitialColor(name);
  const fg = brand?.fg || '#FFFFFF';
  const badge = brand?.badge || (name.trim().slice(0, 2).toUpperCase() || 'BK');

  // Authentic geometric vector marks for flagship Nigerian banks & fintechs
  const renderMark = () => {
    switch (code) {
      case '999992': // OPay — signature broken ring
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#1DCF9F" />
            <Circle cx="20" cy="20" r="10.5" stroke="#0B132B" strokeWidth="4.2" fill="none" />
            <Rect x="25.5" y="16.5" width="7" height="7" rx="2" fill="#1DCF9F" />
            <Circle cx="28.5" cy="20" r="2.4" fill="#FFFFFF" />
          </>
        );
      case '999991': // PalmPay — bold geometric P + palm arc
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#6E34FF" />
            <Path
              d="M14 29V11h8.2c4.2 0 7 2.5 7 6.3 0 3.8-2.8 6.3-7 6.3H18.2V29H14zm4.2-9.2h3.6c1.9 0 3.1-1 3.1-2.5s-1.2-2.5-3.1-2.5h-3.6v5z"
              fill="#FFFFFF"
            />
            <Circle cx="27.5" cy="26.5" r="2.6" fill="#A78BFA" />
          </>
        );
      case '50515': // Moniepoint — geometric M wave mark
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#0361F0" />
            <Path
              d="M10.5 27.5V13.5l6.2 7.5 3.3-4.2 3.3 4.2 6.2-7.5v14h-4.1v-7.2l-5.4 6.5-5.4-6.5v7.2h-4.1z"
              fill="#FFFFFF"
            />
          </>
        );
      case '058': // GTBank / GTCO — iconic orange square + white corner box
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#DD4F05" />
            <Rect x="24" y="8" width="8" height="8" rx="1.5" fill="#FFFFFF" />
            <SvgText
              x="20"
              y="30"
              fill="#FFFFFF"
              fontSize="11.5"
              fontWeight="800"
              textAnchor="middle"
              fontFamily="SpaceMono_400Regular, monospace"
            >
              GTCO
            </SvgText>
          </>
        );
      case '044': // Access Bank — iconic triple-chevron diamond
      case '063':
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#FF6B00" />
            <Path d="M13 13l7 7-7 7" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Path d="M20 13l7 7-7 7" stroke="#FFFFFF" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" fill="none" />
            <Circle cx="29.5" cy="20" r="2.2" fill="#A3E635" />
          </>
        );
      case '057': // Zenith Bank — iconic crimson Z ribbon
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#E30613" />
            <Path
              d="M11 12.5h18l-11 15h11"
              stroke="#FFFFFF"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </>
        );
      case '50211': // Kuda — iconic purple K with green dot
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#40196D" />
            <Path
              d="M13 11v18M25 11l-9.5 9 10 9"
              stroke="#FFFFFF"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
            <Circle cx="29.5" cy="27.5" r="2.8" fill="#48D38A" />
          </>
        );
      case '011': // First Bank — deep navy + gold chevron crest
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#003B65" />
            <Polygon points="20,8 30,14 30,24 20,32 10,24 10,14" fill="none" stroke="#F59E0B" strokeWidth="2.4" />
            <SvgText
              x="20"
              y="24"
              fill="#FFFFFF"
              fontSize="12"
              fontWeight="800"
              textAnchor="middle"
              fontFamily="SpaceMono_400Regular, monospace"
            >
              FBN
            </SvgText>
          </>
        );
      case '033': // UBA — bold crimson with white speed stripes
        return (
          <>
            <Rect width="40" height="40" rx="12" fill="#D91E2A" />
            <Path d="M10 11h20M14 15.5h16" stroke="rgba(255,255,255,0.45)" strokeWidth="2" strokeLinecap="round" />
            <SvgText
              x="20"
              y="29"
              fill="#FFFFFF"
              fontSize="12.5"
              fontWeight="800"
              textAnchor="middle"
              fontFamily="SpaceMono_400Regular, monospace"
            >
              UBA
            </SvgText>
          </>
        );
      default: // Polished geometric crest badge for all other Nigerian banks
        return (
          <>
            <Rect width="40" height="40" rx="12" fill={bg} />
            <Circle cx="33" cy="8" r="9" fill="rgba(255,255,255,0.12)" />
            <Circle cx="8" cy="34" r="7" fill="rgba(0,0,0,0.12)" />
            <SvgText
              x="20"
              y="24.5"
              fill={fg}
              fontSize={badge.length >= 4 ? '10' : badge.length === 3 ? '11.5' : '13.5'}
              fontWeight="800"
              textAnchor="middle"
              fontFamily="SpaceMono_400Regular, monospace"
            >
              {badge}
            </SvgText>
          </>
        );
    }
  };

  return (
    <View style={{ width: size, height: size, borderRadius: Math.round(size * 0.3), overflow: 'hidden' }}>
      <Svg width={size} height={size} viewBox="0 0 40 40">
        {renderMark()}
      </Svg>
    </View>
  );
}

/**
 * Fallback slug map for banks that don't carry a `slug` field directly.
 * Exported for use in useBanks hook and other consumers.
 */
export const BANK_SLUGS_MAP: Record<string, string> = {
  '011': 'first-bank-of-nigeria',
  '023': 'citibank-nigeria',
  '032': 'union-bank-of-nigeria',
  '033': 'united-bank-for-africa',
  '035': 'wema-bank',
  '035A': 'alat-by-wema',
  '044': 'access-bank',
  '050': 'ecobank-nigeria',
  '057': 'zenith-bank',
  '058': 'guaranty-trust-bank',
  '063': 'access-bank-diamond',
  '068': 'standard-chartered-bank',
  '070': 'fidelity-bank',
  '076': 'polaris-bank',
  '082': 'keystone-bank',
  '100': 'suntrust-bank',
  '101': 'providus-bank',
  '102': 'titan-trust-bank',
  '104': 'parallex-bank',
  '105': 'premiumtrust-bank',
  '107': 'optimus-bank-limited',
  '00103': 'globus-bank',
  '214': 'first-city-monument-bank',
  '215': 'unity-bank',
  '221': 'stanbic-ibtc-bank',
  '232': 'sterling-bank',
  '301': 'jaiz-bank',
  '302': 'taj-bank',
  '303': 'lotus-bank',
  '565': 'carbon',
  '566': 'vfd',
  '51318': 'fairmoney-microfinance-bank',
  '50211': 'kuda-bank',
  '50515': 'moniepoint-mfb-ng',
  '100002': 'paga',
  '120001': '9mobile-9payment-service-bank',
  '120003': 'mtn-momo-psb',
  '120004': 'airtel-smartcash-psb',
  '999991': 'palmpay',
  '999992': 'paycom',
};

/** Official Nigerian Banks Logo API (https://nigerianbanks.xyz/) */
const LOGO_BASE = 'https://nigerianbanks.xyz/logo';

function getBankLogoUrl(
  bankCode?: string,
  bankName?: string,
  slug?: string | null,
  directLogo?: string | null
): string | null {
  if (directLogo && !directLogo.endsWith('/default-image.png')) return directLogo;
  if (slug) return `${LOGO_BASE}/${slug}.png`;
  const code = bankCode?.trim();
  if (code && BANK_SLUGS_MAP[code]) return `${LOGO_BASE}/${BANK_SLUGS_MAP[code]}.png`;
  const cleanName = bankName?.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-');
  return cleanName ? `${LOGO_BASE}/${cleanName}.png` : null;
}

/** Module-level cache of remote logo URLs so remounts render instantly without flickering. */
const LOADED_LOGO_URLS = new Set<string>();
const FAILED_LOGO_URLS = new Set<string>();

export function BankLogo({
  name,
  bankCode,
  slug,
  logo,
  size = 40,
}: {
  name: string;
  bankCode?: string | null;
  slug?: string | null;
  logo?: string | null;
  size?: number;
}) {
  const code = bankCode?.trim();
  const url = getBankLogoUrl(code, name, slug, logo);
  const [loaded, setLoaded] = useState(() => Boolean(url && LOADED_LOGO_URLS.has(url)));
  const [failed, setFailed] = useState(() => Boolean(url && FAILED_LOGO_URLS.has(url)));
  const radius = Math.round(size * 0.3);

  useEffect(() => {
    if (!url) {
      setLoaded(false);
      setFailed(true);
      return;
    }
    setLoaded(LOADED_LOGO_URLS.has(url));
    setFailed(FAILED_LOGO_URLS.has(url));
  }, [url]);

  const showFallbackVector = !url || failed;

  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: 'hidden',
        position: 'relative',
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: showFallbackVector ? 'transparent' : 'rgba(148, 163, 184, 0.16)',
      }}
    >
      {/* Only show geometric vector fallback when there is no remote URL or the remote image failed */}
      {showFallbackVector ? (
        <BankVectorMark name={name} bankCode={code} size={size} />
      ) : null}

      {/* Official bank logo — cached URLs render immediately at opacity 1 with zero flicker */}
      {url && !failed && (
        <Image
          source={{ uri: url }}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: size,
            height: size,
            borderRadius: radius,
            backgroundColor: '#FFFFFF',
            opacity: loaded ? 1 : 0,
          }}
          resizeMode="contain"
          onLoad={() => {
            LOADED_LOGO_URLS.add(url);
            setLoaded(true);
          }}
          onError={() => {
            FAILED_LOGO_URLS.add(url);
            setFailed(true);
          }}
        />
      )}
    </View>
  );
}

export function BankPickerModal({
  visible,
  onClose,
  onSelect,
  selectedBankCode,
  banks,
  banksLoading = false,
  accountNumber,
}: BankPickerModalProps) {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const [search, setSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);
  const [storedRecentCodes, setStoredRecentCodes] = useState<string[]>([]);

  const recentRecipients = useRecipientsStore((s) => s.recentBank);
  const savedRecipients = useRecipientsStore((s) => s.savedBank);

  useEffect(() => {
    if (visible) {
      void loadStoredRecentCodes().then(setStoredRecentCodes);
    } else {
      setSearch('');
      setSearchFocused(false);
    }
  }, [visible]);

  const bankByCode = useMemo(() => {
    const map = new Map<string, BankItem>();
    banks.forEach((b) => map.set(b.code, b));
    return map;
  }, [banks]);

  // Combine persisted recent bank codes + recipient store recent/saved bank codes (deduplicated)
  const recentBanks = useMemo(() => {
    const codes: string[] = [];
    const pushCode = (code?: string | null) => {
      if (!code || codes.includes(code)) return;
      if (bankByCode.has(code)) codes.push(code);
    };
    storedRecentCodes.forEach(pushCode);
    recentRecipients.forEach((r) => pushCode(r.bankCode));
    savedRecipients.forEach((r) => pushCode(r.bankCode));
    return codes.slice(0, MAX_RECENT_BANKS).map((c) => bankByCode.get(c)!);
  }, [storedRecentCodes, recentRecipients, savedRecipients, bankByCode]);

  // Suggested popular banks
  const suggestedBanks = useMemo(() => {
    const list: BankItem[] = [];
    POPULAR_BANK_CODES.forEach((code) => {
      const found = bankByCode.get(code);
      if (found) list.push(found);
    });
    return list;
  }, [bankByCode]);

  // Phone-number account match suggestions (e.g. 10-digit account starting with 7, 8, or 9)
  const cleanAccount = (accountNumber || '').replace(/\D/g, '');
  const phoneMatchedBanks = useMemo(() => {
    if (cleanAccount.length !== 10 || !/^[789]/.test(cleanAccount)) return [];
    return PHONE_NUMBER_BANK_CODES.map((code) => bankByCode.get(code)).filter(
      (b): b is BankItem => Boolean(b)
    );
  }, [cleanAccount, bankByCode]);

  // Alphabetically sorted full list, filtered by search query (matches slug, fullName, name, or code)
  const sortedFilteredBanks = useMemo(() => {
    const term = search.trim().toLowerCase();
    const base = [...banks].sort((a, b) => getBankSlug(a).localeCompare(getBankSlug(b)));
    if (!term) return base;
    return base.filter((bank) =>
      `${bank.name} ${bank.fullName || ''} ${getBankSlug(bank)} ${bank.code}`
        .toLowerCase()
        .includes(term)
    );
  }, [search, banks]);

  const handlePickBank = useCallback(
    (bank: BankItem) => {
      haptics.tap();
      const nextCodes = [bank.code, ...storedRecentCodes.filter((c) => c !== bank.code)].slice(
        0,
        MAX_RECENT_BANKS
      );
      setStoredRecentCodes(nextCodes);
      void saveStoredRecentCodes(nextCodes);
      onSelect(bank);
      onClose();
    },
    [storedRecentCodes, onSelect, onClose]
  );

  const handleClearRecents = useCallback(() => {
    haptics.tap();
    setStoredRecentCodes([]);
    void saveStoredRecentCodes([]);
  }, []);

  const isSearching = search.trim().length > 0;
  const labelColor = hexToRgba(palette.text, 0.45);
  const subtleSurface = hexToRgba(palette.text, 0.05);

  const renderDiscoveryHeader = () => {
    if (isSearching) {
      return (
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionLabel, { color: labelColor }]}>
            SEARCH RESULTS ({sortedFilteredBanks.length})
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.discoveryContainer}>
        {/* Smart Phone-Number Account Match Banner */}
        {phoneMatchedBanks.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Sparkles size={13} color={palette.success} />
                <Text style={[styles.sectionLabel, { color: palette.success }]}>
                  MATCHED FOR {cleanAccount}
                </Text>
              </View>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {phoneMatchedBanks.map((bank) => {
                const active = bank.code === selectedBankCode;
                return (
                  <Pressable
                    key={`phone-${bank.code}`}
                    onPress={() => handlePickBank(bank)}
                    style={({ pressed }) => [
                      styles.recentChip,
                      {
                        backgroundColor: active
                          ? hexToRgba(palette.success, 0.14)
                          : palette.card,
                        borderColor: active ? palette.success : hexToRgba(palette.success, 0.35),
                      },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <BankLogo name={bank.name} bankCode={bank.code} slug={bank.slug} logo={bank.logo} size={32} />
                    <Text
                      style={[styles.recentChipName, { color: palette.text }]}
                      numberOfLines={1}
                    >
                      {shortBankLabel(bank.name)}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Recently Used Banks */}
        {recentBanks.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <View style={styles.sectionTitleGroup}>
                <Clock size={12} color={labelColor} />
                <Text style={[styles.sectionLabel, { color: labelColor }]}>RECENTLY USED</Text>
              </View>
              {storedRecentCodes.length > 0 && (
                <Pressable onPress={handleClearRecents} hitSlop={10}>
                  <Text style={[styles.clearText, { color: hexToRgba(palette.text, 0.5) }]}>
                    Clear
                  </Text>
                </Pressable>
              )}
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.horizontalScrollContent}
              keyboardShouldPersistTaps="handled"
            >
              {recentBanks.map((bank) => {
                const active = bank.code === selectedBankCode;
                return (
                  <Pressable
                    key={`recent-${bank.code}`}
                    onPress={() => handlePickBank(bank)}
                    style={({ pressed }) => [
                      styles.recentChip,
                      {
                        backgroundColor: active
                          ? hexToRgba(palette.primary, 0.12)
                          : palette.card,
                        borderColor: active ? palette.primary : palette.border,
                      },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    <BankLogo name={bank.name} bankCode={bank.code} slug={bank.slug} logo={bank.logo} size={28} />
                    <Text
                      style={[styles.recentChipName, { color: palette.text }]}
                      numberOfLines={1}
                    >
                      {shortBankLabel(bank.name)}
                    </Text>
                    {active && (
                      <View style={[styles.miniCheck, { backgroundColor: palette.primary }]}>
                        <Check size={10} color={palette.bg} strokeWidth={3} />
                      </View>
                    )}
                  </Pressable>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* Suggested / Popular Banks 3x3 Grid */}
        {suggestedBanks.length > 0 && (
          <View style={styles.sectionBlock}>
            <View style={styles.sectionHeaderRow}>
              <Text style={[styles.sectionLabel, { color: labelColor }]}>SUGGESTED BANKS</Text>
            </View>
            <View style={styles.suggestedGrid}>
              {suggestedBanks.map((bank) => {
                const active = bank.code === selectedBankCode;
                return (
                  <Pressable
                    key={`suggested-${bank.code}`}
                    onPress={() => handlePickBank(bank)}
                    style={({ pressed }) => [
                      styles.suggestedTile,
                      {
                        backgroundColor: active
                          ? hexToRgba(palette.primary, 0.12)
                          : palette.card,
                        borderColor: active ? palette.primary : palette.border,
                      },
                      pressed && { opacity: 0.75 },
                    ]}
                  >
                    {active && (
                      <View style={[styles.tileActiveCheck, { backgroundColor: palette.primary }]}>
                        <Check size={10} color={palette.bg} strokeWidth={3} />
                      </View>
                    )}
                    <BankLogo name={bank.name} bankCode={bank.code} slug={bank.slug} logo={bank.logo} size={40} />
                    <Text
                      style={[styles.suggestedTileName, { color: palette.text }]}
                      numberOfLines={1}
                    >
                      {shortBankLabel(bank.name)}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        )}

        {/* All Banks Header */}
        <View style={styles.sectionHeaderRow}>
          <Text style={[styles.sectionLabel, { color: labelColor }]}>
            ALL BANKS ({sortedFilteredBanks.length})
          </Text>
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView edges={['top', 'left', 'right']} style={[styles.safeArea, { backgroundColor: palette.bg }]}>
        <KeyboardAvoidingView
          style={styles.flex}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          {/* Top Navigation Header */}
          <View style={styles.header}>
            <Pressable
              onPress={() => {
                haptics.tap();
                onClose();
              }}
              accessibilityRole="button"
              accessibilityLabel="Close bank picker"
              hitSlop={12}
              style={({ pressed }) => [
                styles.backButton,
                { backgroundColor: palette.card, borderColor: palette.border },
                pressed && { opacity: 0.65 },
              ]}
            >
              <ArrowLeft size={20} color={palette.text} />
            </Pressable>

            <View style={styles.headerTitleWrap}>
              <Text style={[Typography.title1, { color: palette.text }]}>Select bank</Text>
            </View>
          </View>

          {/* Sticky Search Input */}
          <View style={styles.searchOuter}>
            <View
              style={[
                styles.searchBox,
                {
                  backgroundColor: palette.card,
                  borderColor: searchFocused ? palette.text : palette.border,
                  borderWidth: searchFocused ? 1.5 : 1,
                },
              ]}
            >
              <Search size={18} color={hexToRgba(palette.text, 0.45)} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                onFocus={() => setSearchFocused(true)}
                onBlur={() => setSearchFocused(false)}
                placeholder="Search bank name or slug…"
                placeholderTextColor={hexToRgba(palette.text, 0.4)}
                style={[styles.searchInput, { color: palette.text }]}
                autoCorrect={false}
                autoCapitalize="none"
                returnKeyType="search"
              />
              {search.length > 0 && (
                <Pressable
                  onPress={() => {
                    haptics.tap();
                    setSearch('');
                  }}
                  hitSlop={10}
                  style={[styles.clearSearchBtn, { backgroundColor: subtleSurface }]}
                >
                  <X size={14} color={palette.text} />
                </Pressable>
              )}
            </View>
          </View>

          {/* Content Area */}
          {banksLoading && banks.length === 0 ? (
            <View style={[styles.skeletonList, { paddingBottom: Math.max(insets.bottom + 16, 24) }]}>
              {Array.from({ length: 8 }).map((_, idx) => (
                <View
                  key={idx}
                  style={[
                    styles.skeletonRow,
                    { backgroundColor: palette.card, borderColor: palette.border },
                  ]}
                >
                  <AnimatedSkeleton width={40} height={40} borderRadius={10} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <AnimatedSkeleton width={160} height={14} borderRadius={4} />
                    <AnimatedSkeleton width={110} height={10} borderRadius={4} />
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <FlatList
              data={sortedFilteredBanks}
              keyExtractor={(item, idx) => `${item.code}-${item.slug || idx}`}
              ListHeaderComponent={renderDiscoveryHeader}
              contentContainerStyle={[
                styles.listContent,
                { paddingBottom: Math.max(insets.bottom + 24, 44) },
              ]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              initialNumToRender={20}
              maxToRenderPerBatch={25}
              windowSize={10}
              ListEmptyComponent={
                <View
                  style={[
                    styles.emptyCard,
                    { backgroundColor: palette.card, borderColor: palette.border },
                  ]}
                >
                  <View style={[styles.emptyIconCircle, { backgroundColor: subtleSurface }]}>
                    <Search size={20} color={hexToRgba(palette.text, 0.5)} />
                  </View>
                  <Text style={[Typography.bodyBold, { color: palette.text }]}>
                    No matching bank found
                  </Text>
                  <Text
                    style={[
                      Typography.footnote,
                      { color: hexToRgba(palette.text, 0.5), textAlign: 'center' },
                    ]}
                  >
                    We couldn't find any bank matching "{search.trim()}".
                  </Text>
                  {isSearching && (
                    <Pressable
                      onPress={() => {
                        haptics.tap();
                        setSearch('');
                      }}
                      style={({ pressed }) => [
                        styles.resetSearchBtn,
                        { backgroundColor: palette.text },
                        pressed && { opacity: 0.8 },
                      ]}
                    >
                      <Text style={[Typography.currencySub, { color: palette.bg, fontSize: 12 }]}>
                        Clear search
                      </Text>
                    </Pressable>
                  )}
                </View>
              }
              renderItem={({ item, index }) => {
                const active = item.code === selectedBankCode;
                const isFirst = index === 0;
                const isLast = index === sortedFilteredBanks.length - 1;
                const slugLabel = getBankSlug(item);
                const fullBankName = item.fullName || item.name;

                return (
                  <Pressable
                    onPress={() => handlePickBank(item)}
                    style={({ pressed }) => [
                      styles.bankRow,
                      {
                        backgroundColor: active
                          ? hexToRgba(palette.primary, 0.1)
                          : palette.card,
                        borderColor: palette.border,
                      },
                      isFirst && styles.bankRowFirst,
                      isLast && styles.bankRowLast,
                      !isLast && { borderBottomWidth: StyleSheet.hairlineWidth },
                      pressed && { backgroundColor: subtleSurface },
                    ]}
                  >
                    <BankLogo
                      name={item.name}
                      bankCode={item.code}
                      slug={item.slug}
                      logo={item.logo}
                      size={40}
                    />
                    <View style={styles.bankRowCopy}>
                      <Text
                        style={[
                          styles.bankRowSlug,
                          { color: palette.text },
                        ]}
                        numberOfLines={1}
                      >
                        {slugLabel}
                      </Text>
                      <Text
                        style={[
                          styles.bankRowFullName,
                          { color: hexToRgba(palette.text, 0.5) },
                        ]}
                        numberOfLines={1}
                      >
                        {fullBankName}
                      </Text>
                    </View>

                    {active ? (
                      <View style={[styles.activeCheckCircle, { backgroundColor: palette.success }]}>
                        <Check size={13} color="#FFFFFF" strokeWidth={3} />
                      </View>
                    ) : (
                      <ChevronRight size={16} color={hexToRgba(palette.text, 0.25)} />
                    )}
                  </Pressable>
                );
              }}
            />
          )}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: Spacing.md,
    paddingTop: 8,
    paddingBottom: 12,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleWrap: {
    flex: 1,
    gap: 2,
  },
  searchOuter: {
    paddingHorizontal: Spacing.md,
    paddingBottom: 12,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    paddingHorizontal: 14,
    height: 48,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
    fontFamily: Typography.body.fontFamily,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : {}),
  },
  clearSearchBtn: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: Spacing.md,
    paddingBottom: 44,
  },
  discoveryContainer: {
    gap: 20,
    paddingTop: 4,
    paddingBottom: 8,
  },
  sectionBlock: {
    gap: 10,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
  },
  sectionTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionLabel: {
    fontFamily: Typography.family.mono,
    fontSize: 11,
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  clearText: {
    fontSize: 12,
    fontFamily: Typography.currencySub.fontFamily,
  },
  horizontalScrollContent: {
    gap: 10,
    paddingRight: 4,
  },
  recentChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 7,
    paddingLeft: 8,
    paddingRight: 14,
    borderRadius: 999,
    borderWidth: 1,
  },
  recentChipName: {
    fontSize: 13,
    fontFamily: Typography.bodyBold.fontFamily,
  },
  suggestedGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  suggestedTile: {
    width: '31%',
    flexGrow: 1,
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 14,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    position: 'relative',
  },
  tileActiveCheck: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestedTileName: {
    fontSize: 12,
    textAlign: 'center',
    fontFamily: Typography.bodyBold.fontFamily,
  },
  miniCheck: {
    width: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderLeftWidth: 1,
    borderRightWidth: 1,
  },
  bankRowFirst: {
    borderTopWidth: 1,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  bankRowLast: {
    borderBottomWidth: 1,
    borderBottomLeftRadius: 20,
    borderBottomRightRadius: 20,
  },
  bankRowCopy: {
    flex: 1,
    gap: 2,
  },
  bankRowSlug: {
    fontSize: 14,
    fontFamily: Typography.family.mono,
  },
  bankRowFullName: {
    fontSize: 12,
    fontFamily: Typography.body.fontFamily,
  },
  activeCheckCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  inactiveRadio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
  },
  skeletonList: {
    paddingHorizontal: Spacing.md,
    gap: 10,
    paddingTop: 8,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  emptyCard: {
    marginTop: 16,
    borderRadius: 20,
    borderWidth: 1,
    paddingVertical: 36,
    paddingHorizontal: 24,
    alignItems: 'center',
    gap: 8,
  },
  emptyIconCircle: {
    width: 48,
    height: 48,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  resetSearchBtn: {
    marginTop: 8,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 12,
  },
});
