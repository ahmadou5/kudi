import React, { useEffect, useMemo, useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  Image,
} from 'react-native';
import { ChevronRight, Copy, Zap, ArrowDownCircle, ShieldCheck, AlertTriangle, Clock, ArrowLeft, RotateCw, Landmark } from 'lucide-react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import QRCodeStyled from 'react-native-qrcode-styled';
import { useAppPalette, hexToRgba } from '../../src/lib/theme';
import { Typography } from '../../src/constants/typography';
import { AppModal, useAppModal } from '../../src/components/ui/AppModal';
import { ChainLogo } from '../../src/components/ui/ChainLogo';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import * as Clipboard from 'expo-clipboard';
import { useVirtualAccounts } from '../../src/hooks/useVirtualAccounts';
import { useKudiWallet } from '../../src/hooks/useKudiWallet';
import { useAuthStore } from '../../src/store/auth.store';
import {
  useChainsStore,
  getDepositChains,
  getEnabledDepositTokens,
  findChain,
  resolveWalletAddressForChain,
  PublicChainConfig,
} from '../../src/store/chains.store';
import { EnterSection } from '../../src/lib/animations';
import { haptics } from '../../src/lib/haptics';

// ─── Types ────────────────────────────────────────────────────────────────────

type DepositViewMode = 'select' | 'onchain' | 'offchain';

interface TokenDefinition {
  id: string;
  name: string;
  description: string;
  color: string;
  logo?: any;
  chains: PublicChainConfig[];
  /** Recommended chain — shown first and pre-selected */
  defaultChain: string;
}

// ─── Known Token Metadata ─────────────────────────────────────────────────────

const TOKEN_META: Record<string, { name: string; color: string; logo?: any }> = {
  USDC: {
    name: 'USD Coin',
    color: '#2775CA',
    logo: require('../../assets/logos/usdc.png'),
  },
  AUSD: {
    name: 'Agora USD',
    color: '#8B5CF6',
    logo: require('../../assets/logos/ausd.png'),
  },
  NGNC: {
    name: 'Naira Coin',
    color: '#10B981',
    logo: require('../../assets/logos/ngnc.png'),
  },
  USDT: {
    name: 'Tether USD',
    color: '#26A17B',
  },
};

// ─── Component ────────────────────────────────────────────────────────────────

export default function DepositTab() {
  const palette = useAppPalette();
  const insets = useSafeAreaInsets();
  const isDark = palette.text === '#FFFFFF';
  const wallets = useAuthStore(s => s.wallets);
  const chains = useChainsStore(s => s.chains);
  const { data: apiVirtualAccounts } = useVirtualAccounts();
  const { refetchBalance, refetchTransactions } = useKudiWallet();
  const modal = useAppModal();

  const depositChains = useMemo(() => {
    const active = getDepositChains(chains);
    return active.length > 0 ? active : chains;
  }, [chains]);

  // Build token list dynamically from enabled deposit chains & per-chain enabled stablecoins
  const tokens: TokenDefinition[] = useMemo(() => {
    const grouped = new Map<string, PublicChainConfig[]>();
    for (const c of depositChains) {
      const enabledTokens = getEnabledDepositTokens(c);
      for (const tok of enabledTokens) {
        const sym = (tok.symbol || c.tokenSymbol || 'USDC').toUpperCase();
        const existing = grouped.get(sym) || [];
        if (!existing.some((item) => item.id === c.id)) {
          existing.push(c);
        }
        grouped.set(sym, existing);
      }
    }

    const list: TokenDefinition[] = [];
    grouped.forEach((chainList, sym) => {
      const meta = TOKEN_META[sym] || {
        name: sym,
        color: chainList[0]?.color || '#2775CA',
      };
      const names = chainList.map(c => c.shortName);
      const description =
        names.length === 1
          ? `Available on ${chainList[0].name}`
          : `Available on ${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
      const defaultChainObj = chainList.find(c => c.isDefault) || chainList[0];
      list.push({
        id: sym,
        name: meta.name,
        description,
        color: meta.color,
        logo: meta.logo,
        chains: chainList,
        defaultChain: defaultChainObj.id,
      });
    });

    return list;
  }, [depositChains]);

  const [viewMode, setViewMode] = useState<DepositViewMode>('select');

  // On-chain state — token first, then chain
  const [selectedToken, setSelectedToken] = useState<string | null>(null);
  const [selectedChain, setSelectedChain] = useState<string>(() => depositChains[0]?.id || 'solana');

  // Off-chain state
  const [selectedOffchainAcc, setSelectedOffchainAcc] = useState<string>('');

  // Keep selected token/chain valid if chains update in real time
  useEffect(() => {
    if (selectedToken) {
      const matchedToken = tokens.find(t => t.id === selectedToken);
      if (!matchedToken) {
        if (tokens.length === 1) {
          setSelectedToken(tokens[0].id);
          setSelectedChain(tokens[0].defaultChain);
        } else {
          setSelectedToken(null);
        }
        return;
      }
      if (!matchedToken.chains.some(c => c.id === selectedChain)) {
        setSelectedChain(matchedToken.defaultChain);
      }
    } else if (depositChains.length > 0 && !depositChains.some(c => c.id === selectedChain)) {
      setSelectedChain(depositChains[0].id);
    }
  }, [tokens, depositChains, selectedToken, selectedChain]);

  // ── Virtual accounts ──
  const virtualAccounts = (apiVirtualAccounts || []).map((va, idx: number) => ({
    id: (va as any).id || `${va.currency || 'NGN'}_${idx}`,
    bankName: va.bankName || 'Partner Bank',
    accountNumber: va.accountNumber,
    accountName: va.accountName || 'Verified Account',
    currency: (va.currency || 'NGN').toUpperCase(),
    routingNumber: va.routingNumber || va.metadata?.routingNumber,
    iban: va.iban || va.metadata?.iban,
    bicSwift: va.bicSwift || va.bic || va.metadata?.bicSwift || va.metadata?.bic,
    sortCode: va.sortCode || va.metadata?.sortCode,
    type:
      va.currency === 'USD'
        ? 'ACH & Wire Transfer'
        : va.currency === 'EUR'
          ? 'SEPA Instant Transfer'
          : va.currency === 'GBP'
            ? 'Faster Payments (FPS)'
            : 'Local Bank Transfer',
    accentColor:
      va.currency === 'USD'
        ? '#60A5FA'
        : va.currency === 'EUR'
          ? '#818CF8'
          : va.currency === 'GBP'
            ? '#F472B6'
            : palette.success
  }));

  // ── Handlers ──
  const [isScanning, setIsScanning] = useState(false);

  const handleRefreshDeposits = async () => {
    haptics.tap();
    setIsScanning(true);
    try {
      await Promise.all([refetchBalance(), refetchTransactions()]);
      modal.alert(
        'Balances Refreshed',
        'We checked for your latest deposits and synced your wallet balance and activity.',
        'info'
      );
    } catch {
      modal.alert('Refresh Error', 'Could not refresh balances right now. Please try again.', 'error');
    } finally {
      setIsScanning(false);
    }
  };

  const handleCopy = async (text: string, label: string) => {
    haptics.tap();
    try { await Clipboard.setStringAsync(text); } catch {}
    modal.alert('Copied!', `${label} copied to clipboard`, 'success');
  };

  const handleOpenOnchain = () => {
    haptics.tap();
    setViewMode('onchain');
    // Auto-select sole token & chain in single-chain mode
    if (tokens.length === 1) {
      setSelectedToken(tokens[0].id);
      setSelectedChain(tokens[0].defaultChain);
    }
  };

  const handleSelectToken = (token: TokenDefinition) => {
    haptics.tap();
    setSelectedToken(token.id);
    setSelectedChain(token.defaultChain);
  };

  const handleBack = () => {
    haptics.tap();
    if (viewMode === 'onchain' && selectedToken !== null && tokens.length > 1) {
      setSelectedToken(null);
      return;
    }
    if (viewMode !== 'select') {
      setViewMode('select');
      setSelectedToken(null);
      return;
    }
    router.back();
  };

  // ── Derived ──
  const tokenDef = tokens.find(t => t.id === selectedToken) || (tokens.length === 1 ? tokens[0] : undefined);
  const chainDef =
    (tokenDef ? findChain(tokenDef.chains, selectedChain) || tokenDef.chains[0] : undefined) ||
    findChain(depositChains, selectedChain) ||
    depositChains[0];
  const depositAddress = resolveWalletAddressForChain(wallets, chainDef);
  const currentVA = virtualAccounts.find(a => a.id === selectedOffchainAcc) || virtualAccounts[0];

  const headerTitle =
    viewMode === 'select' ? 'Deposit Funds' :
    viewMode === 'onchain' && !selectedToken ? 'Select Token' :
    viewMode === 'onchain' ? `Deposit ${selectedToken}` :
    'Virtual Bank Account';

  // ─── Render Helpers ───────────────────────────────────────────────────────

  const renderBgPattern = (color: string) => (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[styles.ring1, { borderColor: hexToRgba(palette.text, isDark ? 0.07 : 0.05) }]} />
      <View style={[styles.ring2, { borderColor: hexToRgba(palette.text, isDark ? 0.05 : 0.04) }]} />
      <View style={[styles.glow, { backgroundColor: color, opacity: isDark ? 0.1 : 0.06 }]} />
    </View>
  );

  const renderTokenIcon = (token: TokenDefinition, size: number) => {
    if (token.logo) {
      return <Image source={token.logo} style={{ width: size, height: size, borderRadius: size / 2 }} />;
    }
    if (token.id.toUpperCase() === 'USDT') {
      return (
        <Svg width={size} height={size} viewBox="0 0 64 64">
          <Circle cx="32" cy="32" r="32" fill="#26A17B" />
          <Path
            d="M35.4 34.4V34.4C35.2 34.4 34.2 34.5 32 34.5C30.2 34.5 28.9 34.4 28.5 34.4V34.4C21.7 34.1 16.6 32.9 16.6 31.5C16.6 30.1 21.7 28.9 28.5 28.6V33.2C28.9 33.2 30.3 33.3 32.1 33.3C34.2 33.3 35.2 33.2 35.4 33.2V28.6C42.2 28.9 47.3 30.1 47.3 31.5C47.3 32.9 42.2 34.1 35.4 34.4ZM35.4 28.1V24H44.8V17.7H19.2V24H28.5V28.1C20.8 28.4 15 29.9 15 31.8C15 33.7 20.8 35.2 28.5 35.6V49H35.4V35.6C43.1 35.2 48.9 33.7 48.9 31.8C48.9 29.9 43.1 28.4 35.4 28.1Z"
            fill="#FFFFFF"
          />
        </Svg>
      );
    }
    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: token.color,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ color: '#FFF', fontFamily: Typography.title3.fontFamily, fontSize: Math.max(9, Math.round(size * 0.4)) }}>
          {token.id.slice(0, 2)}
        </Text>
      </View>
    );
  };

  // ─── Token Selector ───────────────────────────────────────────────────────

  const renderTokenSelector = () => (
    <View style={styles.stack}>
      <EnterSection index={0}>
        <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 8, letterSpacing: 0.8 }]}>
          SELECT TOKEN TO DEPOSIT
        </Text>
      </EnterSection>

      {tokens.map((token, idx) => (
        <EnterSection key={token.id} index={idx + 1}>
          <TouchableOpacity
            onPress={() => handleSelectToken(token)}
            activeOpacity={0.85}
            style={[styles.tokenCard, { backgroundColor: palette.card, borderColor: palette.border }]}
          >
            {renderBgPattern(token.color)}

            <View style={styles.tokenCardRow}>
              <View style={[styles.tokenLogoWrap, { backgroundColor: token.color + '18', borderColor: token.color + '40' }]}>
                {renderTokenIcon(token, 34)}
              </View>

              <View style={{ flex: 1 }}>
                <View style={styles.tokenNameRow}>
                  <Text style={[Typography.bodyBold, { color: palette.text }]}>{token.id}</Text>
                  <Text style={[Typography.caption, { color: palette.textSecondary, marginLeft: 6 }]}>{token.name}</Text>
                </View>
                <Text style={[Typography.footnote, { color: palette.textSecondary, marginTop: 2 }]}>
                  {token.description}
                </Text>

                {/* Chain availability pills */}
                <View style={styles.chainPillsRow}>
                  {token.chains.map(c => {
                    const pillColor = c.color || '#3B82F6';
                    return (
                      <View
                        key={c.id}
                        style={[styles.chainPill, { backgroundColor: pillColor + '22', borderColor: pillColor + '55' }]}
                      >
                        <ChainLogo chain={c.id} logoUrl={c.logoUrl} color={c.color} shortName={c.shortName} size={11} />
                        <Text style={[Typography.caption, { color: pillColor, fontSize: 10 }]}>
                          {c.shortName}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>

              <ChevronRight size={18} color={palette.textSecondary} />
            </View>
          </TouchableOpacity>
        </EnterSection>
      ))}
    </View>
  );

  // ─── Chain Selector (shown after token) ──────────────────────────────────

  const renderChainSelector = () => {
    if (!tokenDef || !chainDef) return null;
    const availableChains = tokenDef.chains;
    const chainColor = chainDef.color || '#3B82F6';

    return (
      <View style={styles.stack}>
        {/* Token summary pill */}
        <EnterSection index={0}>
          <View style={[styles.selectedTokenBanner, { backgroundColor: tokenDef.color + '18', borderColor: tokenDef.color + '40' }]}>
            {renderTokenIcon(tokenDef, 22)}
            <Text style={[Typography.bodyBold, { color: tokenDef.color }]}>{tokenDef.id}</Text>
            <Text style={[Typography.footnote, { color: palette.textSecondary, marginLeft: 4 }]}>{tokenDef.name}</Text>
            {tokens.length > 1 && (
              <TouchableOpacity
                onPress={() => {
                  haptics.tap();
                  setSelectedToken(null);
                }}
                style={[styles.changePill, { backgroundColor: hexToRgba(palette.text, 0.15) }]}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text style={[Typography.caption, { color: palette.textSecondary }]}>Change</Text>
              </TouchableOpacity>
            )}
          </View>
        </EnterSection>

        {/* Chain tabs — only if token has multiple chains */}
        <EnterSection index={1}>
          {availableChains.length > 1 ? (
            <>
              <Text style={[Typography.caption, { color: palette.textSecondary, letterSpacing: 0.8, marginBottom: 4 }]}>
                SELECT NETWORK
              </Text>
              {availableChains.length === 2 ? (
                <View style={styles.chainTabRow}>
                  {availableChains.map(chain => {
                    const active = chainDef.id === chain.id;
                    const cColor = chain.color || '#3B82F6';
                    return (
                      <TouchableOpacity
                        key={chain.id}
                        onPress={() => {
                          haptics.tap();
                          setSelectedChain(chain.id);
                        }}
                        activeOpacity={0.8}
                        style={[
                          styles.chainTab,
                          {
                            backgroundColor: active ? palette.text : palette.card,
                            borderColor: active ? cColor : palette.border
                          }
                        ]}
                      >
                        <ChainLogo chain={chain.id} logoUrl={chain.logoUrl} color={chain.color} shortName={chain.shortName} size={16} />
                        <Text style={[Typography.footnote, { color: active ? palette.bg : palette.textSecondary }]}>
                          {chain.shortName}
                        </Text>
                        {active && (
                          <View style={[styles.activeDot, { backgroundColor: cColor }]} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chainScrollRow}
                >
                  {availableChains.map(chain => {
                    const active = chainDef.id === chain.id;
                    const cColor = chain.color || '#3B82F6';
                    return (
                      <TouchableOpacity
                        key={chain.id}
                        onPress={() => {
                          haptics.tap();
                          setSelectedChain(chain.id);
                        }}
                        activeOpacity={0.8}
                        style={[
                          styles.chainScrollPill,
                          {
                            backgroundColor: active ? palette.text : palette.card,
                            borderColor: active ? cColor : palette.border
                          }
                        ]}
                      >
                        <ChainLogo chain={chain.id} logoUrl={chain.logoUrl} color={chain.color} shortName={chain.shortName} size={16} />
                        <Text style={[Typography.footnote, { color: active ? palette.bg : palette.textSecondary }]}>
                          {chain.shortName}
                        </Text>
                        {active && (
                          <View style={[styles.activeDot, { backgroundColor: cColor }]} />
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              )}
            </>
          ) : (
            // Single chain — just show it as info, no choice needed
            <View style={[styles.singleChainInfo, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <ChainLogo
                chain={availableChains[0].id}
                logoUrl={availableChains[0].logoUrl}
                color={availableChains[0].color}
                shortName={availableChains[0].shortName}
                size={18}
              />
              <View>
                <Text style={[Typography.bodyBold, { color: palette.text }]}>{availableChains[0].name}</Text>
                <Text style={[Typography.footnote, { color: palette.textSecondary }]}>
                  {tokenDef.id} deposits are active on {availableChains[0].shortName}
                </Text>
              </View>
            </View>
          )}
        </EnterSection>

        {/* Address Card */}
        <EnterSection index={2}>
          <View style={[styles.addressCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            {renderBgPattern(chainColor)}

            {/* Real QR Code (only rendered when depositAddress is loaded) */}
            {depositAddress ? (
              <View style={[styles.qrFrame, { borderColor: hexToRgba(palette.text, isDark ? 0.12 : 0.1), backgroundColor: palette.bg }]}>
                <QRCodeStyled
                  data={depositAddress}
                  size={146}
                  color={palette.text}
                  pieceBorderRadius={4}
                  isPiecesGlued={false}
                  outerEyesOptions={{ borderRadius: 12 }}
                  innerEyesOptions={{ borderRadius: 8 }}
                  renderBackground={() => (
                    <Rect width="100%" height="100%" fill={palette.bg} rx={8} />
                  )}
                />
                <View style={[styles.qrBadge, { backgroundColor: palette.bg, borderColor: palette.border }]}>
                  {renderTokenIcon(tokenDef, 20)}
                </View>
              </View>
            ) : null}

            <Text style={[Typography.title2, { color: palette.text, marginTop: 10, marginBottom: 4 }]}>
              {tokenDef.id} · {chainDef.shortName}
            </Text>
            <Text style={[Typography.caption, { color: palette.textSecondary, marginBottom: 14 }]}>
              Send only {tokenDef.id} on {chainDef.name}
            </Text>

            {/* Address box */}
            {depositAddress ? (
              <>
                <View style={[styles.addrBox, { backgroundColor: palette.bg, borderColor: palette.border }]}>
                  <Text style={[styles.addrText, { color: palette.textSecondary }]} numberOfLines={2} selectable>
                    {depositAddress}
                  </Text>
                </View>
                <TouchableOpacity
                  style={[styles.copyBtn, { backgroundColor: palette.text }]}
                  onPress={() => handleCopy(depositAddress, `${tokenDef.id} ${chainDef.shortName} Address`)}
                  activeOpacity={0.8}
                >
                  <Copy size={16} color={palette.bg} />
                  <Text style={[Typography.bodyBold, { color: palette.bg }]}>
                    Copy {chainDef.shortName} Address
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.copyBtn, { backgroundColor: palette.card, borderWidth: 1, borderColor: palette.border, marginTop: 8 }]}
                  onPress={handleRefreshDeposits}
                  activeOpacity={0.8}
                  disabled={isScanning}
                >
                  <RotateCw size={16} color={palette.text} />
                  <Text style={[Typography.bodyBold, { color: palette.text }]}>
                    {isScanning ? 'Refreshing Balance…' : 'Refresh Deposit Status'}
                  </Text>
                </TouchableOpacity>
              </>
            ) : (
              <View style={[styles.addrBox, { backgroundColor: palette.bg, borderColor: palette.border }]}>
                <Text style={[Typography.caption, { color: palette.textSecondary, textAlign: 'center' }]}>
                  Wallet address not available. Please log out and back in.
                </Text>
              </View>
            )}
          </View>
        </EnterSection>

        {/* Info pills */}
        <EnterSection index={3}>
          <View style={styles.infoRow}>
            <View style={[styles.infoBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <Zap size={16} color={palette.success} />
              <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>SPEED</Text>
              <Text style={[Typography.bodyBold, { color: palette.success }]}>{chainDef.speed || '~2 sec'}</Text>
            </View>
            <View style={[styles.infoBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <ArrowDownCircle size={16} color={palette.text} />
              <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>MIN DEPOSIT</Text>
              <Text style={[Typography.bodyBold, { color: palette.text }]}>{chainDef.minDeposit || '0.10'} {tokenDef.id}</Text>
            </View>
            <View style={[styles.infoBox, { backgroundColor: palette.card, borderColor: palette.border }]}>
              <ShieldCheck size={16} color={palette.warning} />
              <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 2 }]}>NETWORK FEE</Text>
              <Text style={[Typography.bodyBold, { color: palette.warning }]}>Free</Text>
            </View>
          </View>
        </EnterSection>

        {/* Warning banner */}
        <EnterSection index={4}>
          <View style={[styles.warningBanner, { backgroundColor: hexToRgba(palette.warning, 0.1), borderColor: hexToRgba(palette.warning, 0.3) }]}>
            <AlertTriangle size={18} color={palette.warning} />
            <Text style={[Typography.footnote, { color: palette.text, flex: 1, lineHeight: 18 }]}>
              Only send <Text style={{ fontFamily: Typography.title3.fontFamily, color: tokenDef.color }}>{tokenDef.id}</Text> to this address on {chainDef.name}. Sending any other token will result in permanent loss of funds.
            </Text>
          </View>
        </EnterSection>
      </View>
    );
  };

  // ─── Off-Chain ────────────────────────────────────────────────────────────

  const renderOffchain = () => {
    if (!currentVA) {
      return (
        <EnterSection index={0}>
          <View style={[styles.virtualCard, { backgroundColor: palette.card, borderColor: palette.border, alignItems: 'center', paddingVertical: 28, gap: 12 }]}>
            <View style={{ width: 52, height: 52, borderRadius: 16, backgroundColor: hexToRgba(palette.primary, 0.14), alignItems: 'center', justifyContent: 'center' }}>
              <Landmark size={24} color={palette.primary} />
            </View>
            <Text style={[Typography.title2, { color: palette.text, textAlign: 'center' }]}>
              No Virtual Account Yet
            </Text>
            <Text style={[Typography.footnote, { color: palette.textSecondary, textAlign: 'center', lineHeight: 19, maxWidth: 280 }]}>
              Complete identity verification to activate your dedicated Naira or global bank virtual account.
            </Text>
            <TouchableOpacity
              onPress={() => {
                haptics.tap();
                router.push('/kyc');
              }}
              activeOpacity={0.85}
              style={[styles.copyBtn, { backgroundColor: palette.text, marginTop: 6 }]}
            >
              <Text style={[Typography.bodyBold, { color: palette.bg }]}>Verify Identity</Text>
            </TouchableOpacity>
          </View>
        </EnterSection>
      );
    }

    const currencySymbol = (code: string) =>
      code === 'NGN' ? '₦' : code === 'EUR' ? '€' : code === 'GBP' ? '£' : '$';

    return (
      <View style={styles.stack}>
        {/* Tab switcher */}
        <EnterSection index={0}>
          <View style={styles.chainTabRow}>
            {virtualAccounts.map(acc => {
              const active = currentVA.id === acc.id;
              return (
                <TouchableOpacity
                  key={acc.id}
                  onPress={() => {
                    haptics.tap();
                    setSelectedOffchainAcc(acc.id);
                  }}
                  activeOpacity={0.8}
                  style={[
                    styles.chainTab,
                    {
                      backgroundColor: active ? palette.text : palette.card,
                      borderColor: active ? acc.accentColor : palette.border
                    }
                  ]}
                >
                  <Text style={[Typography.bodyBold, { color: active ? acc.accentColor : palette.textSecondary }]}>
                    {currencySymbol(acc.currency)}
                  </Text>
                  <Text style={[Typography.footnote, { color: active ? palette.bg : palette.textSecondary }]}>
                    {acc.currency} Account
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </EnterSection>

        {/* Account card */}
        <EnterSection index={1}>
          <View style={[styles.virtualCard, { backgroundColor: palette.card, borderColor: palette.border }]}>
            {renderBgPattern(currentVA.accentColor)}

            <View style={styles.vaHeaderRow}>
              <Text style={[Typography.caption, { color: currentVA.accentColor }]}>{currentVA.type}</Text>
              <View style={[styles.currencyPill, { backgroundColor: currentVA.accentColor + '22' }]}>
                <Text style={[Typography.caption, { color: currentVA.accentColor }]}>{currentVA.currency}</Text>
              </View>
            </View>

            <Text style={[Typography.title2, { color: palette.text, marginTop: 10 }]}>{currentVA.bankName}</Text>

            <View style={[styles.accNumRow, { backgroundColor: palette.bg, borderColor: palette.border }]}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={[Typography.caption, { color: palette.textSecondary }]}>
                  {currentVA.currency === 'EUR' ? 'IBAN' : 'ACCOUNT NUMBER'}
                </Text>
                <Text style={[Typography.currencyDisplay, { color: palette.text, fontSize: 22, letterSpacing: 1 }]} selectable>
                  {currentVA.currency === 'EUR' ? (currentVA.iban || currentVA.accountNumber) : currentVA.accountNumber}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() =>
                  handleCopy(
                    currentVA.currency === 'EUR' ? (currentVA.iban || currentVA.accountNumber) : currentVA.accountNumber,
                    `${currentVA.bankName} Account Number`
                  )
                }
                style={[styles.miniCopy, { backgroundColor: palette.text }]}
                activeOpacity={0.8}
              >
                <Copy size={15} color={palette.bg} />
              </TouchableOpacity>
            </View>

            <View style={styles.accMetaRow}>
              <View>
                <Text style={[Typography.caption, { color: palette.textSecondary }]}>BENEFICIARY</Text>
                <Text style={[Typography.bodyBold, { color: palette.text }]}>{currentVA.accountName}</Text>
              </View>
              {!!currentVA.routingNumber && (
                <View>
                  <Text style={[Typography.caption, { color: palette.textSecondary }]}>ROUTING</Text>
                  <Text style={[Typography.bodyBold, { color: palette.text }]}>{currentVA.routingNumber}</Text>
                </View>
              )}
              {!!currentVA.sortCode && (
                <View>
                  <Text style={[Typography.caption, { color: palette.textSecondary }]}>SORT CODE</Text>
                  <Text style={[Typography.bodyBold, { color: palette.text }]}>{currentVA.sortCode}</Text>
                </View>
              )}
              {!!currentVA.bicSwift && (
                <View>
                  <Text style={[Typography.caption, { color: palette.textSecondary }]}>BIC / SWIFT</Text>
                  <Text style={[Typography.bodyBold, { color: palette.text }]}>{currentVA.bicSwift}</Text>
                </View>
              )}
            </View>
          </View>
        </EnterSection>

        <EnterSection index={2}>
          <View style={[styles.noticeCard, { backgroundColor: hexToRgba(palette.success, 0.1), borderColor: hexToRgba(palette.success, 0.3) }]}>
            <Clock size={18} color={palette.success} />
            <Text style={[Typography.footnote, { color: palette.text, flex: 1, lineHeight: 18 }]}>
              Bank transfers are credited to your Kudi balance automatically once settled by the banking partner.
            </Text>
          </View>
        </EnterSection>
      </View>
    );
  };

  // ─── Selection screen ─────────────────────────────────────────────────────

  const renderSelect = () => {
    const tokenNames = tokens.map(t => t.id).join(', ');
    const chainNames = depositChains.map(c => c.shortName).join(', ');
    return (
      <View style={styles.stack}>
        <EnterSection index={0}>
          <TouchableOpacity
            onPress={handleOpenOnchain}
            activeOpacity={0.85}
            style={[styles.choiceCard, { backgroundColor: palette.card, borderColor: palette.border }]}
          >
            {renderBgPattern(depositChains[0]?.color || '#9945FF')}
            <View style={styles.choiceTop}>
              <View style={styles.choiceBadgesRow}>
                {tokens.slice(0, 3).map(token => (
                  <View
                    key={token.id}
                    style={[styles.assetBadge, { backgroundColor: hexToRgba(palette.text, isDark ? 0.08 : 0.06) }]}
                  >
                    {renderTokenIcon(token, 16)}
                    <Text style={[Typography.caption, { color: palette.text }]}>{token.id}</Text>
                  </View>
                ))}
              </View>
              <ChevronRight size={20} color={palette.textSecondary} />
            </View>
            <Text style={[Typography.title2, { color: palette.text, marginTop: 14 }]}>On-Chain Deposit</Text>
            <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 4, lineHeight: 18 }]}>
              Deposit {tokenNames || 'USDC'} via {chainNames || 'supported networks'}. Get your deposit address instantly.
            </Text>
          </TouchableOpacity>
        </EnterSection>

        <EnterSection index={1}>
          <TouchableOpacity
            onPress={() => {
              haptics.tap();
              setViewMode('offchain');
            }}
            activeOpacity={0.85}
            style={[styles.choiceCard, { backgroundColor: palette.card, borderColor: palette.border }]}
          >
            {renderBgPattern('#34D399')}
            <View style={styles.choiceTop}>
              <View style={styles.choiceBadgesRow}>
                {['₦', '$', '€'].map(sym => (
                  <View key={sym} style={[styles.assetBadge, { backgroundColor: hexToRgba(palette.text, isDark ? 0.08 : 0.06) }]}>
                    <Text style={[Typography.bodyBold, { color: palette.text, fontSize: 13 }]}>{sym}</Text>
                  </View>
                ))}
              </View>
              <ChevronRight size={20} color={palette.textSecondary} />
            </View>
            <Text style={[Typography.title2, { color: palette.text, marginTop: 14 }]}>Bank Transfer</Text>
            <Text style={[Typography.caption, { color: palette.textSecondary, marginTop: 4, lineHeight: 18 }]}>
              Deposit NGN or USD via local bank transfer to your dedicated virtual account.
            </Text>
          </TouchableOpacity>
        </EnterSection>
      </View>
    );
  };

  // ─── Root render ──────────────────────────────────────────────────────────

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: palette.bg }]}
      contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: Math.max(insets.bottom + 24, 32) }}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={handleBack}
          style={[styles.backBtn, { backgroundColor: palette.card, borderColor: palette.border }]}
          activeOpacity={0.7}
        >
          <ArrowLeft size={20} color={palette.text} />
        </TouchableOpacity>
        <Text style={[Typography.title1, { color: palette.text }]}>{headerTitle}</Text>
      </View>

      {/* Content */}
      {viewMode === 'select' && renderSelect()}
      {viewMode === 'onchain' && !selectedToken && renderTokenSelector()}
      {viewMode === 'onchain' && !!selectedToken && renderChainSelector()}
      {viewMode === 'offchain' && renderOffchain()}

      <AppModal config={modal.config} onClose={modal.hide} />
    </ScrollView>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: { flexDirection: 'column', alignItems: 'flex-start', gap: 14, marginBottom: 16 },
  backBtn: { width: 40, height: 40, borderRadius: 20, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  stack: { gap: 14 },

  // Selection cards
  choiceCard: { position: 'relative', overflow: 'hidden', padding: 22, borderRadius: 24, borderWidth: 1, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.08, shadowRadius: 10, elevation: 4 },
  choiceTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  choiceBadgesRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  assetBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14 },
  miniLogo: { width: 16, height: 16, borderRadius: 8 },

  // Token cards
  tokenCard: { position: 'relative', overflow: 'hidden', padding: 16, borderRadius: 20, borderWidth: 1 },
  tokenCardRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  tokenLogoWrap: { width: 52, height: 52, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  tokenLogo: { width: 34, height: 34, borderRadius: 17 },
  tokenNameRow: { flexDirection: 'row', alignItems: 'center' },
  chainPillsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chainPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, borderWidth: 1 },

  // Selected token banner
  selectedTokenBanner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1 },
  bannerLogo: { width: 22, height: 22, borderRadius: 11 },
  changePill: { marginLeft: 'auto' as any, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 },

  // Chain tabs
  chainTabRow: { flexDirection: 'row', gap: 10 },
  chainTab: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, borderRadius: 28, borderWidth: 1 },
  chainScrollRow: { flexDirection: 'row', gap: 8, paddingRight: 8 },
  chainScrollPill: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 28, borderWidth: 1 },
  activeDot: { width: 6, height: 6, borderRadius: 3 },

  // Single chain info
  singleChainInfo: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1 },

  // Address card
  addressCard: { position: 'relative', overflow: 'hidden', padding: 22, borderRadius: 24, borderWidth: 1, alignItems: 'center' },
  qrFrame: { width: 168, height: 168, borderRadius: 22, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginVertical: 8, position: 'relative' },
  qrBadge: { position: 'absolute', width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: '#FFF' },
  addrBox: { width: '100%', padding: 14, borderRadius: 16, borderWidth: 1, marginBottom: 14 },
  addrText: { textAlign: 'center', fontSize: 12, lineHeight: 19, fontFamily: Typography.title3.fontFamily },
  copyBtn: { width: '100%', height: 48, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },

  // Info row
  infoRow: { flexDirection: 'row', gap: 10 },
  infoBox: { flex: 1, padding: 12, borderRadius: 18, borderWidth: 1, alignItems: 'center', gap: 2 },

  // Warning
  warningBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1 },

  // Virtual account
  virtualCard: { position: 'relative', overflow: 'hidden', padding: 20, borderRadius: 22, borderWidth: 1 },
  vaHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  currencyPill: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12 },
  accNumRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 16, borderWidth: 1, marginVertical: 14 },
  miniCopy: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  accMetaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16 },

  // Notice
  noticeCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1 },

  // Background pattern
  ring1: { position: 'absolute', top: -60, right: -50, width: 220, height: 220, borderRadius: 110, borderWidth: 1.5 },
  ring2: { position: 'absolute', top: -20, right: -10, width: 140, height: 140, borderRadius: 70, borderWidth: 1 },
  glow: { position: 'absolute', top: -30, right: 10, width: 150, height: 150, borderRadius: 75 },
});
