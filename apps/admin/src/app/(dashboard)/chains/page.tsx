'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  loadChainsState,
  toggleChainConfig,
  setChainMode,
  addEvmChain,
  deleteCustomChain,
  testChainRpc,
  AdminChainItem,
  ChainMode,
  AddEvmChainPayload
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  CheckCircle2,
  Shield,
  AlertTriangle,
  Layers,
  Copy,
  Check,
  Plus,
  Trash2,
  ArrowDownToLine,
  ArrowUpFromLine,
  X,
  Loader2,
  RefreshCw,
  Globe,
  Power
} from 'lucide-react';

type EvmPreset = {
  key: string;
  label: string;
  id: string;
  name: string;
  shortName: string;
  evmChainId: string;
  rpcPlaceholder: string;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals: string;
  confirmationThreshold: string;
  explorerTxUrlTemplate: string;
  explorerName: string;
  color: string;
};

const EVM_PRESETS: EvmPreset[] = [
  {
    key: 'base',
    label: 'Base',
    id: 'base',
    name: 'Base',
    shortName: 'Base',
    evmChainId: '8453',
    rpcPlaceholder: 'https://mainnet.base.org',
    tokenContractAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
    tokenSymbol: 'USDC',
    tokenDecimals: '6',
    confirmationThreshold: '12',
    explorerTxUrlTemplate: 'https://basescan.org/tx/{txHash}',
    explorerName: 'BaseScan',
    color: '#0052FF'
  },
  {
    key: 'polygon',
    label: 'Polygon',
    id: 'polygon',
    name: 'Polygon PoS',
    shortName: 'Polygon',
    evmChainId: '137',
    rpcPlaceholder: 'https://polygon-rpc.com',
    tokenContractAddress: '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
    tokenSymbol: 'USDC',
    tokenDecimals: '6',
    confirmationThreshold: '64',
    explorerTxUrlTemplate: 'https://polygonscan.com/tx/{txHash}',
    explorerName: 'PolygonScan',
    color: '#8247E5'
  },
  {
    key: 'arbitrum',
    label: 'Arbitrum',
    id: 'arbitrum',
    name: 'Arbitrum One',
    shortName: 'Arbitrum',
    evmChainId: '42161',
    rpcPlaceholder: 'https://arb1.arbitrum.io/rpc',
    tokenContractAddress: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
    tokenSymbol: 'USDC',
    tokenDecimals: '6',
    confirmationThreshold: '12',
    explorerTxUrlTemplate: 'https://arbiscan.io/tx/{txHash}',
    explorerName: 'Arbiscan',
    color: '#28A0F0'
  },
  {
    key: 'optimism',
    label: 'Optimism',
    id: 'optimism',
    name: 'OP Mainnet',
    shortName: 'Optimism',
    evmChainId: '10',
    rpcPlaceholder: 'https://mainnet.optimism.io',
    tokenContractAddress: '0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
    tokenSymbol: 'USDC',
    tokenDecimals: '6',
    confirmationThreshold: '12',
    explorerTxUrlTemplate: 'https://optimistic.etherscan.io/tx/{txHash}',
    explorerName: 'OP Etherscan',
    color: '#FF0420'
  },
  {
    key: 'bsc',
    label: 'BNB Chain',
    id: 'bsc',
    name: 'BNB Smart Chain',
    shortName: 'BNB',
    evmChainId: '56',
    rpcPlaceholder: 'https://bsc-dataseed.binance.org',
    tokenContractAddress: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d',
    tokenSymbol: 'USDC',
    tokenDecimals: '18',
    confirmationThreshold: '15',
    explorerTxUrlTemplate: 'https://bscscan.com/tx/{txHash}',
    explorerName: 'BscScan',
    color: '#F0B90B'
  },
  {
    key: 'custom',
    label: 'Custom EVM',
    id: '',
    name: '',
    shortName: '',
    evmChainId: '',
    rpcPlaceholder: 'https://rpc.example.com',
    tokenContractAddress: '',
    tokenSymbol: 'USDC',
    tokenDecimals: '6',
    confirmationThreshold: '12',
    explorerTxUrlTemplate: 'https://explorer.example.com/tx/{txHash}',
    explorerName: '',
    color: '#10B981'
  }
];

type AddChainFormState = {
  id: string;
  name: string;
  shortName: string;
  evmChainId: string;
  rpcUrl: string;
  rpcUrlFallback: string;
  tokenContractAddress: string;
  tokenSymbol: string;
  tokenDecimals: string;
  treasuryAddress: string;
  confirmationThreshold: string;
  explorerTxUrlTemplate: string;
  explorerName: string;
  color: string;
  enabled: boolean;
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
};

const EMPTY_FORM: AddChainFormState = {
  id: '',
  name: '',
  shortName: '',
  evmChainId: '',
  rpcUrl: '',
  rpcUrlFallback: '',
  tokenContractAddress: '',
  tokenSymbol: 'USDC',
  tokenDecimals: '6',
  treasuryAddress: '',
  confirmationThreshold: '12',
  explorerTxUrlTemplate: '',
  explorerName: '',
  color: '#10B981',
  enabled: true,
  depositsEnabled: true,
  withdrawalsEnabled: false
};

function isDefaultChain(chain: AdminChainItem): boolean {
  if (typeof chain.isDefault === 'boolean') return chain.isDefault;
  const lower = chain.id.toLowerCase();
  return lower.includes('solana') || lower.includes('monad');
}

function getRpcHost(rpcUrl: string): string {
  if (!rpcUrl) return 'Not configured';
  try {
    return new URL(rpcUrl).host;
  } catch {
    return rpcUrl;
  }
}

function truncateAddress(addr: string): string {
  if (!addr) return '—';
  if (addr.length <= 18) return addr;
  return `${addr.slice(0, 10)}…${addr.slice(-6)}`;
}

export default function ChainsConfigPage() {
  const [chains, setChains] = useState<AdminChainItem[]>([]);
  const [mode, setMode] = useState<ChainMode>('MULTI');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [banner, setBanner] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [modeSwitching, setModeSwitching] = useState<string | null>(null);
  const [busyChainKey, setBusyChainKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedValue, setCopiedValue] = useState<string | null>(null);

  const [track, setTrack] = useState<'TRACK_A' | 'TRACK_B'>('TRACK_A');

  // Add EVM Chain modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<string>('base');
  const [form, setForm] = useState<AddChainFormState>(EMPTY_FORM);
  const [rpcPlaceholder, setRpcPlaceholder] = useState<string>('https://mainnet.base.org');
  const [rpcTesting, setRpcTesting] = useState(false);
  const [rpcTestResult, setRpcTestResult] = useState<{ ok: boolean; chainId?: number; latencyMs: number; error: string | null } | null>(null);

  const handleTestRpc = async () => {
    if (!form.rpcUrl.trim()) return;
    setRpcTesting(true);
    setRpcTestResult(null);
    try {
      const expected = form.evmChainId ? Number(form.evmChainId) : undefined;
      const res = await testChainRpc(form.rpcUrl.trim(), expected);
      setRpcTestResult(res);
    } catch (err) {
      setRpcTestResult({ ok: false, latencyMs: 0, error: err instanceof Error ? err.message : 'RPC test failed' });
    } finally {
      setRpcTesting(false);
    }
  };
  const [submittingAdd, setSubmittingAdd] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const showBanner = useCallback((tone: 'success' | 'error', message: string) => {
    setBanner({ tone, message });
  }, []);

  useEffect(() => {
    if (!banner) return;
    const timer = setTimeout(() => setBanner(null), 5000);
    return () => clearTimeout(timer);
  }, [banner]);

  const fetchChains = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const state = await loadChainsState();
      setChains(state.chains);
      setMode(state.mode);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchChains(false);
  }, [fetchChains]);

  useEffect(() => {
    if (!addModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submittingAdd) {
        setAddModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addModalOpen, submittingAdd]);

  const activeChains = chains.filter((c) => c.enabled);
  const activeCount = activeChains.length;
  const effectiveMode: ChainMode = activeCount <= 1 ? 'SINGLE' : mode;
  const singleActiveChainId = activeCount === 1 ? activeChains[0]?.id : null;

  const solanaChain = chains.find((c) => c.type === 'SOLANA' || c.id.toLowerCase().includes('solana'));
  const monadChain = chains.find((c) => c.id.toLowerCase().includes('monad'));
  const customChains = chains.filter((c) => c.id !== solanaChain?.id && c.id !== monadChain?.id);

  const handleCopy = (value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value);
      setCopiedValue(value);
      setTimeout(() => setCopiedValue(null), 2000);
    }
  };

  const handleModeSwitch = async (targetKey: string, payload: { mode: ChainMode; chainId?: string }) => {
    setModeSwitching(targetKey);
    setBanner(null);
    try {
      const res = await setChainMode(payload);
      if (res.chains.length > 0) {
        setChains(res.chains);
      } else {
        await fetchChains(true);
      }
      setMode(res.mode);
      if (payload.mode === 'MULTI') {
        showBanner('success', 'Switched to Multi-Chain Mode — all configured chains enabled.');
      } else {
        const targetChain = res.chains.find((c) => c.id === payload.chainId) || chains.find((c) => c.id === payload.chainId);
        showBanner('success', `Switched to Single-Chain Mode (${targetChain?.shortName || targetChain?.name || payload.chainId} only).`);
      }
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : 'Failed to switch chain mode.');
    } finally {
      setModeSwitching(null);
    }
  };

  const handleToggleEnabled = async (chain: AdminChainItem) => {
    if (chain.enabled && activeCount <= 1) {
      showBanner('error', `Cannot suspend ${chain.name}: at least one chain must remain active.`);
      return;
    }

    const actionKey = `${chain.id}:enabled`;
    setBusyChainKey(actionKey);
    setBanner(null);
    try {
      const res = await toggleChainConfig(chain.id, { enabled: !chain.enabled });
      if (res.chains.length > 0) {
        setChains(res.chains);
      } else {
        setChains((prev) => prev.map((c) => (c.id === chain.id ? { ...c, enabled: !chain.enabled } : c)));
      }
      setMode(res.mode);
      showBanner('success', `${chain.name} ${!chain.enabled ? 'enabled and polling' : 'suspended'}.`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : `Failed to update ${chain.name}.`);
    } finally {
      setBusyChainKey(null);
    }
  };

  const handleToggleRail = async (chain: AdminChainItem, field: 'depositsEnabled' | 'withdrawalsEnabled') => {
    const currentValue = field === 'depositsEnabled' ? chain.depositsEnabled ?? chain.enabled : chain.withdrawalsEnabled ?? chain.enabled;
    const nextValue = !currentValue;
    const actionKey = `${chain.id}:${field}`;
    setBusyChainKey(actionKey);
    setBanner(null);
    try {
      const res = await toggleChainConfig(chain.id, { [field]: nextValue });
      if (res.chains.length > 0) {
        setChains(res.chains);
      } else {
        setChains((prev) => prev.map((c) => (c.id === chain.id ? { ...c, [field]: nextValue } : c)));
      }
      const label = field === 'depositsEnabled' ? 'Deposits' : 'Withdrawals';
      showBanner('success', `${label} ${nextValue ? 'enabled' : 'paused'} for ${chain.shortName || chain.name}.`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : `Failed to update ${chain.name}.`);
    } finally {
      setBusyChainKey(null);
    }
  };

  const handleDeleteChain = async (chain: AdminChainItem) => {
    const actionKey = `${chain.id}:delete`;
    setBusyChainKey(actionKey);
    setBanner(null);
    try {
      const res = await deleteCustomChain(chain.id);
      if (res.chains.length > 0) {
        setChains(res.chains);
      } else {
        setChains((prev) => prev.filter((c) => c.id !== chain.id));
      }
      setMode(res.mode);
      setConfirmDeleteId(null);
      showBanner('success', `Removed custom chain "${chain.name}".`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : `Failed to remove ${chain.name}.`);
    } finally {
      setBusyChainKey(null);
    }
  };

  const applyPreset = (preset: EvmPreset) => {
    setSelectedPreset(preset.key);
    setRpcPlaceholder(preset.rpcPlaceholder);
    setAddError(null);
    setForm((prev) => ({
      ...prev,
      id: preset.id,
      name: preset.name,
      shortName: preset.shortName,
      evmChainId: preset.evmChainId,
      rpcUrl: '',
      rpcUrlFallback: '',
      tokenContractAddress: preset.tokenContractAddress,
      tokenSymbol: preset.tokenSymbol,
      tokenDecimals: preset.tokenDecimals,
      confirmationThreshold: preset.confirmationThreshold,
      explorerTxUrlTemplate: preset.explorerTxUrlTemplate,
      explorerName: preset.explorerName,
      color: preset.color
    }));
  };

  const openAddModal = () => {
    const defaultPreset = EVM_PRESETS[0];
    setSelectedPreset(defaultPreset.key);
    setRpcPlaceholder(defaultPreset.rpcPlaceholder);
    setAddError(null);
    setForm({
      ...EMPTY_FORM,
      id: defaultPreset.id,
      name: defaultPreset.name,
      shortName: defaultPreset.shortName,
      evmChainId: defaultPreset.evmChainId,
      tokenContractAddress: defaultPreset.tokenContractAddress,
      tokenSymbol: defaultPreset.tokenSymbol,
      tokenDecimals: defaultPreset.tokenDecimals,
      confirmationThreshold: defaultPreset.confirmationThreshold,
      explorerTxUrlTemplate: defaultPreset.explorerTxUrlTemplate,
      explorerName: defaultPreset.explorerName,
      color: defaultPreset.color
    });
    setAddModalOpen(true);
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);

    const slug = form.id.trim().toLowerCase();
    const name = form.name.trim();
    const shortName = form.shortName.trim() || name;
    const evmChainId = Number(form.evmChainId);
    const rpcUrl = form.rpcUrl.trim();
    const rpcUrlFallback = form.rpcUrlFallback.trim();
    const tokenContractAddress = form.tokenContractAddress.trim();
    const tokenSymbol = form.tokenSymbol.trim().toUpperCase();
    const tokenDecimals = Number(form.tokenDecimals);
    const confirmationThreshold = Number(form.confirmationThreshold);
    const treasuryAddress = form.treasuryAddress.trim();
    const explorerTxUrlTemplate = form.explorerTxUrlTemplate.trim();
    const explorerName = form.explorerName.trim();
    const color = form.color.trim();

    if (!name) return setAddError('Chain name is required.');
    if (!slug || !/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
      return setAddError('Chain slug ID must contain only lowercase letters, numbers, and hyphens.');
    }
    if (!Number.isInteger(evmChainId) || evmChainId <= 0) {
      return setAddError('EVM Chain ID must be a positive integer (e.g. 8453 for Base).');
    }
    if (!rpcUrl || !/^https?:\/\/.+/.test(rpcUrl)) {
      return setAddError('A valid HTTP(S) Primary RPC URL is required.');
    }
    if (rpcUrlFallback && !/^https?:\/\/.+/.test(rpcUrlFallback)) {
      return setAddError('Fallback RPC URL must be a valid HTTP(S) URL.');
    }
    if (!/^0x[a-fA-F0-9]{40}$/.test(tokenContractAddress)) {
      return setAddError('Token contract address must be a valid 42-character 0x EVM address.');
    }
    if (!tokenSymbol) {
      return setAddError('Token symbol is required (e.g. USDC).');
    }
    if (!Number.isInteger(tokenDecimals) || tokenDecimals < 0 || tokenDecimals > 18) {
      return setAddError('Token decimals must be an integer between 0 and 18.');
    }
    if (treasuryAddress && !/^0x[a-fA-F0-9]{40}$/.test(treasuryAddress)) {
      return setAddError('Treasury address must be a valid 42-character 0x EVM address.');
    }
    if (!Number.isInteger(confirmationThreshold) || confirmationThreshold < 1) {
      return setAddError('Confirmation threshold must be a positive integer.');
    }
    if (!explorerTxUrlTemplate || !/^https?:\/\/.+/.test(explorerTxUrlTemplate)) {
      return setAddError('Explorer Tx URL template must be a valid HTTP(S) URL (e.g. https://basescan.org/tx/{txHash}).');
    }

    const payload: AddEvmChainPayload = {
      id: slug,
      name,
      shortName,
      evmChainId,
      rpcUrl,
      ...(rpcUrlFallback ? { rpcUrlFallback } : {}),
      tokenContractAddress,
      tokenSymbol,
      tokenDecimals,
      ...(treasuryAddress ? { treasuryAddress } : {}),
      confirmationThreshold,
      explorerTxUrlTemplate,
      ...(explorerName ? { explorerName } : {}),
      ...(color ? { color } : {}),
      enabled: form.enabled,
      depositsEnabled: form.depositsEnabled,
      withdrawalsEnabled: form.withdrawalsEnabled
    };

    setSubmittingAdd(true);
    try {
      const res = await addEvmChain(payload);
      if (res.chains.length > 0) {
        setChains(res.chains);
        setMode(res.mode);
      } else {
        await fetchChains(true);
      }
      setAddModalOpen(false);
      showBanner('success', `Added ${name} (eip155:${evmChainId}) — RPC & ${tokenSymbol} contract verified.`);
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to verify RPC or add chain.');
    } finally {
      setSubmittingAdd(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Global Chain Mode Bar */}
      <div className="rounded-2xl border border-silver-400/20 bg-card/90 p-5 shadow-xs backdrop-blur-md">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <Layers className="h-5 w-5 text-emerald-400 shrink-0" />
              <h2 className="font-display text-xl font-bold text-foreground">Global Chain Mode</h2>
              <Badge
                variant={effectiveMode === 'MULTI' ? 'success' : 'warning'}
                className="font-mono text-[10px] tracking-wider"
              >
                {effectiveMode === 'MULTI' ? 'MULTI-CHAIN MODE' : 'SINGLE-CHAIN MODE'}
              </Badge>
              <Badge variant="silver" className="font-mono text-[10px]">
                {activeCount} / {chains.length} ACTIVE
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground max-w-2xl leading-relaxed">
              Switch between multi-chain deposit routing and single-chain focus with one click. At least one chain must stay active at all times.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant={effectiveMode === 'MULTI' && activeCount === chains.length && chains.length > 1 ? 'primary' : 'outline'}
              loading={modeSwitching === 'MULTI'}
              disabled={modeSwitching !== null || loading || chains.length === 0}
              onClick={() => handleModeSwitch('MULTI', { mode: 'MULTI' })}
              className="text-xs font-semibold"
            >
              Multi-Chain (All)
            </Button>

            {solanaChain && (
              <Button
                size="sm"
                variant={effectiveMode === 'SINGLE' && singleActiveChainId === solanaChain.id ? 'primary' : 'outline'}
                loading={modeSwitching === solanaChain.id}
                disabled={modeSwitching !== null || loading}
                onClick={() => handleModeSwitch(solanaChain.id, { mode: 'SINGLE', chainId: solanaChain.id })}
                className="text-xs font-semibold"
              >
                Solana Only
              </Button>
            )}

            {monadChain && (
              <Button
                size="sm"
                variant={effectiveMode === 'SINGLE' && singleActiveChainId === monadChain.id ? 'primary' : 'outline'}
                loading={modeSwitching === monadChain.id}
                disabled={modeSwitching !== null || loading}
                onClick={() => handleModeSwitch(monadChain.id, { mode: 'SINGLE', chainId: monadChain.id })}
                className="text-xs font-semibold"
              >
                Monad Only
              </Button>
            )}

            {customChains.map((chain) => (
              <Button
                key={chain.id}
                size="sm"
                variant={effectiveMode === 'SINGLE' && singleActiveChainId === chain.id ? 'primary' : 'outline'}
                loading={modeSwitching === chain.id}
                disabled={modeSwitching !== null || loading}
                onClick={() => handleModeSwitch(chain.id, { mode: 'SINGLE', chainId: chain.id })}
                className="text-xs font-semibold"
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: chain.color || '#10B981' }}
                />
                {chain.shortName || chain.name} Only
              </Button>
            ))}
          </div>
        </div>
      </div>

      {/* Live Feedback Banner */}
      {banner && (
        <div
          className={`rounded-xl border p-3.5 text-xs font-semibold flex items-center justify-between gap-3 ${
            banner.tone === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
              : 'border-destructive/30 bg-destructive/10 text-destructive'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {banner.tone === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span className="truncate">{banner.message}</span>
          </div>
          <button
            onClick={() => setBanner(null)}
            className="p-0.5 rounded hover:bg-background/20 transition-colors shrink-0"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Chains Configuration List */}
      <Card
        title="Active Deposit Listeners & RPC Endpoints"
        subtitle="Config-driven listener workers ingest incoming stablecoin transfers and manage per-chain deposit & withdrawal rails"
        headerAction={
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => fetchChains(true)}
              loading={refreshing}
              title="Refresh chain list"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Button size="sm" variant="primary" onClick={openAddModal}>
              <Plus className="h-3.5 w-3.5" />
              Add EVM Chain
            </Button>
          </div>
        }
      >
        {loading ? (
          <div className="flex items-center justify-center py-12 text-xs text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            Loading chain configurations…
          </div>
        ) : chains.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border/70 p-8 text-center space-y-3">
            <Globe className="h-7 w-7 text-muted-foreground mx-auto" />
            <p className="text-sm font-semibold text-foreground">No chains configured</p>
            <p className="text-xs text-muted-foreground max-w-md mx-auto">
              Add an EVM chain or verify the backend admin API connection to manage active networks.
            </p>
            <Button size="sm" variant="primary" onClick={openAddModal}>
              <Plus className="h-3.5 w-3.5" />
              Add EVM Chain
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {chains.map((chain) => {
              const depositsOn = chain.depositsEnabled ?? chain.enabled;
              const withdrawalsOn = chain.withdrawalsEnabled ?? chain.enabled;
              const isLastActive = chain.enabled && activeCount <= 1;
              const isDefault = isDefaultChain(chain);
              const isCustomEvm = !isDefault && chain.type === 'EVM';
              const tokenSymbol = chain.tokenSymbol || chain.token;
              const tokenDecimals = chain.tokenDecimals ?? 6;
              const chainIdBadge =
                chain.type === 'SOLANA'
                  ? 'Solana'
                  : chain.evmChainId
                    ? `eip155:${chain.evmChainId}`
                    : 'EVM';
              const rpcHost = getRpcHost(chain.rpcUrl);
              const isDepositOnly = chain.enabled && depositsOn && !withdrawalsOn;

              return (
                <div
                  key={chain.id}
                  className={`rounded-xl border p-4 transition-all ${
                    chain.enabled
                      ? 'border-border/70 bg-muted/30'
                      : 'border-border/40 bg-muted/15 opacity-85'
                  }`}
                >
                  <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-4">
                    {/* Left: Metadata & Addresses */}
                    <div className="space-y-2.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 rounded-full shrink-0 ring-2 ring-background"
                          style={{ backgroundColor: chain.color || (chain.enabled ? '#10B981' : '#71717A') }}
                        />
                        <span className="font-display text-lg font-bold text-foreground">{chain.name}</span>
                        <Badge variant="silver" className="font-mono text-[10px]">
                          {chainIdBadge}
                        </Badge>
                        <Badge variant="outline" className="font-mono text-[10px] text-emerald-400 border-emerald-500/30">
                          {tokenSymbol} · {tokenDecimals} dec
                        </Badge>
                        {isDepositOnly && (
                          <Badge variant="warning" className="font-mono text-[10px]">
                            DEPOSIT-ONLY
                          </Badge>
                        )}
                        {!isDefault && (
                          <Badge variant="secondary" className="text-[10px]">
                            Custom EVM
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-muted-foreground">
                        <span title={chain.rpcUrl} className="truncate max-w-md">
                          RPC: <span className="text-foreground/90">{rpcHost}</span>
                        </span>
                        <span>
                          Confirmations: <span className="text-foreground/90">{chain.confirmationThreshold}</span>
                        </span>
                        {chain.explorerName && (
                          <span>
                            Explorer: <span className="text-foreground/90">{chain.explorerName}</span>
                          </span>
                        )}
                      </div>

                      {/* Copyable Contract & Treasury Addresses */}
                      <div className="flex flex-wrap items-center gap-3 pt-0.5">
                        {chain.contractAddress && (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                            <span>Contract:</span>
                            <span
                              className="bg-background/80 px-2 py-0.5 rounded border border-border/80 text-foreground/90 select-all"
                              title={chain.contractAddress}
                            >
                              {truncateAddress(chain.contractAddress)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(chain.contractAddress)}
                              className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-colors"
                              title="Copy Token Contract Address"
                            >
                              {copiedValue === chain.contractAddress ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        )}

                        {chain.treasuryAddress && (
                          <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                            <span>Treasury:</span>
                            <span
                              className="bg-background/80 px-2 py-0.5 rounded border border-border/80 text-emerald-400 font-semibold select-all"
                              title={chain.treasuryAddress}
                            >
                              {truncateAddress(chain.treasuryAddress)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(chain.treasuryAddress!)}
                              className="p-1 hover:bg-muted rounded text-muted-foreground hover:text-foreground transition-colors"
                              title="Copy Treasury Address"
                            >
                              {copiedValue === chain.treasuryAddress ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Right: Status, Deposit/Withdrawal Pills, Enable/Suspend & Delete */}
                    <div className="flex flex-col items-start xl:items-end gap-2.5 shrink-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={chain.enabled ? 'success' : 'destructive'} className="text-[10px] font-mono">
                          {chain.enabled ? 'ONLINE & POLLING' : 'SUSPENDED'}
                        </Badge>

                        {/* Deposits Toggle Pill */}
                        <button
                          type="button"
                          disabled={!chain.enabled || busyChainKey !== null}
                          onClick={() => handleToggleRail(chain, 'depositsEnabled')}
                          title={
                            !chain.enabled
                              ? 'Enable chain first to toggle deposits'
                              : depositsOn
                                ? 'Click to pause deposits on this chain'
                                : 'Click to enable deposits on this chain'
                          }
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            depositsOn && chain.enabled
                              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                              : 'border-border/80 bg-background/60 text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          {busyChainKey === `${chain.id}:depositsEnabled` ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <ArrowDownToLine className="h-3 w-3" />
                          )}
                          <span>Deposits {depositsOn ? 'ON' : 'OFF'}</span>
                        </button>

                        {/* Withdrawals Toggle Pill */}
                        <button
                          type="button"
                          disabled={!chain.enabled || busyChainKey !== null}
                          onClick={() => handleToggleRail(chain, 'withdrawalsEnabled')}
                          title={
                            !chain.enabled
                              ? 'Enable chain first to toggle withdrawals'
                              : withdrawalsOn
                                ? 'Click to pause withdrawals (switch to Deposit-Only)'
                                : 'Click to enable withdrawals on this chain'
                          }
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold border transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            withdrawalsOn && chain.enabled
                              ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                              : 'border-amber-500/30 bg-amber-500/10 text-amber-400 hover:bg-amber-500/20'
                          }`}
                        >
                          {busyChainKey === `${chain.id}:withdrawalsEnabled` ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <ArrowUpFromLine className="h-3 w-3" />
                          )}
                          <span>Withdrawals {withdrawalsOn ? 'ON' : 'OFF'}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant={chain.enabled ? 'destructive' : 'primary'}
                          loading={busyChainKey === `${chain.id}:enabled`}
                          disabled={busyChainKey !== null || isLastActive}
                          onClick={() => handleToggleEnabled(chain)}
                          title={
                            isLastActive
                              ? 'At least one chain must remain active. Enable another chain before suspending this one.'
                              : chain.enabled
                                ? `Suspend ${chain.name}`
                                : `Enable ${chain.name}`
                          }
                          className="text-xs h-8 px-3 font-semibold"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {chain.enabled ? 'Suspend' : 'Enable Chain'}
                        </Button>

                        {isCustomEvm && (
                          confirmDeleteId === chain.id ? (
                            <div className="flex items-center gap-1.5 rounded-lg border border-destructive/40 bg-destructive/10 px-2 py-1">
                              <span className="text-[11px] font-semibold text-destructive">Delete?</span>
                              <Button
                                size="sm"
                                variant="destructive"
                                loading={busyChainKey === `${chain.id}:delete`}
                                disabled={busyChainKey !== null}
                                onClick={() => handleDeleteChain(chain)}
                                className="h-6 px-2 text-[11px]"
                              >
                                Confirm
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busyChainKey !== null}
                                onClick={() => setConfirmDeleteId(null)}
                                className="h-6 px-2 text-[11px]"
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={busyChainKey !== null || isLastActive}
                              onClick={() => setConfirmDeleteId(chain.id)}
                              title={
                                isLastActive
                                  ? 'Cannot delete the last active chain'
                                  : `Delete custom chain ${chain.name}`
                              }
                              className="h-8 w-8 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )
                        )}
                      </div>

                      {isLastActive && (
                        <span className="text-[11px] text-amber-400/90 font-medium">
                          Last active chain — enable another chain to suspend
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Track A vs Track B Custody Mode Selector */}
      <div className="rounded-2xl border border-silver-400/20 bg-muted/40 p-5 backdrop-blur-md">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-emerald-400" />
              <h3 className="font-display text-xl font-bold text-foreground">Custody Architecture Mode</h3>
              <Badge variant="silver" className="font-mono text-[10px]">
                SRS §1.6 Compliant
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-1 max-w-2xl leading-relaxed">
              Kudi supports two swappable custody paradigms. Track A leverages self-custodied Privy embedded server keys for
              hackathon and immediate operations. Track B transitions to a licensed VASP partner for scaled institutional custody.
            </p>
          </div>

          <div className="flex items-center gap-2 bg-card p-1.5 rounded-xl border border-border/70 shrink-0">
            <button
              type="button"
              onClick={() => setTrack('TRACK_A')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                track === 'TRACK_A'
                  ? 'bg-foreground text-background shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Track A (Self-Custody)
            </button>
            <button
              type="button"
              onClick={() => setTrack('TRACK_B')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                track === 'TRACK_B'
                  ? 'bg-foreground text-background shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Track B (Licensed VASP)
            </button>
          </div>
        </div>
      </div>

      {/* Add EVM Chain Modal */}
      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          onClick={() => {
            if (!submittingAdd) setAddModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-silver-400/25 bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-border/60 p-5">
              <div>
                <h3 className="font-display text-xl font-bold text-foreground">Add EVM Chain</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Configure a new EVM network. The backend will verify RPC liveness, chain ID, and ERC-20 metadata before saving.
                </p>
              </div>
              <button
                type="button"
                disabled={submittingAdd}
                onClick={() => setAddModalOpen(false)}
                className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors disabled:opacity-50"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="p-5 space-y-5">
              {/* Preset Chips */}
              <div className="space-y-2">
                <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Quick-Fill Presets
                </label>
                <div className="flex flex-wrap gap-2">
                  {EVM_PRESETS.map((preset) => {
                    const active = selectedPreset === preset.key;
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        disabled={submittingAdd}
                        onClick={() => applyPreset(preset)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border transition-all cursor-pointer disabled:opacity-50 ${
                          active
                            ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300 shadow-xs'
                            : 'border-border/80 bg-muted/40 text-muted-foreground hover:text-foreground hover:border-silver-400/40'
                        }`}
                      >
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: preset.color }}
                        />
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {addError && (
                <div className="rounded-xl border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive font-medium flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <span>{addError}</span>
                </div>
              )}

              {/* Identity Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Chain Name *</label>
                  <Input
                    value={form.name}
                    onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                    placeholder="Base"
                    required
                    disabled={submittingAdd}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Short Name *</label>
                  <Input
                    value={form.shortName}
                    onChange={(e) => setForm((prev) => ({ ...prev, shortName: e.target.value }))}
                    placeholder="Base"
                    required
                    disabled={submittingAdd}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Slug ID *</label>
                  <Input
                    mono
                    value={form.id}
                    onChange={(e) => setForm((prev) => ({ ...prev, id: e.target.value.toLowerCase() }))}
                    placeholder="base"
                    required
                    disabled={submittingAdd}
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">EVM Chain ID *</label>
                  <Input
                    mono
                    type="number"
                    min={1}
                    value={form.evmChainId}
                    onChange={(e) => setForm((prev) => ({ ...prev, evmChainId: e.target.value }))}
                    placeholder="8453"
                    required
                    disabled={submittingAdd}
                  />
                </div>
              </div>

              {/* RPC Endpoints */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">Primary RPC URL *</label>
                    <button
                      type="button"
                      disabled={rpcTesting || !form.rpcUrl.trim()}
                      onClick={() => void handleTestRpc()}
                      className="text-[11px] font-mono text-sky-400 hover:text-sky-300 disabled:opacity-40 cursor-pointer"
                    >
                      {rpcTesting ? 'Testing...' : 'Test RPC'}
                    </button>
                  </div>
                  <Input
                    mono
                    type="url"
                    value={form.rpcUrl}
                    onChange={(e) => {
                      setForm((prev) => ({ ...prev, rpcUrl: e.target.value }));
                      setRpcTestResult(null);
                    }}
                    placeholder={rpcPlaceholder}
                    required
                    disabled={submittingAdd}
                  />
                  {rpcTestResult && (
                    <p className={`text-[11px] font-mono ${rpcTestResult.ok ? 'text-emerald-400' : 'text-rose-400'}`}>
                      {rpcTestResult.ok
                        ? `OK · chainId ${rpcTestResult.chainId} · ${rpcTestResult.latencyMs}ms`
                        : `Failed · ${rpcTestResult.error}`}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Fallback RPC URL (optional)</label>
                  <Input
                    mono
                    type="url"
                    value={form.rpcUrlFallback}
                    onChange={(e) => setForm((prev) => ({ ...prev, rpcUrlFallback: e.target.value }))}
                    placeholder="https://backup-rpc.example.com"
                    disabled={submittingAdd}
                  />
                </div>
              </div>

              {/* Token Details */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-6 space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">ERC-20 Token Contract *</label>
                  <Input
                    mono
                    value={form.tokenContractAddress}
                    onChange={(e) => setForm((prev) => ({ ...prev, tokenContractAddress: e.target.value }))}
                    placeholder="0x..."
                    required
                    disabled={submittingAdd}
                  />
                </div>
                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Symbol *</label>
                  <Input
                    mono
                    value={form.tokenSymbol}
                    onChange={(e) => setForm((prev) => ({ ...prev, tokenSymbol: e.target.value.toUpperCase() }))}
                    placeholder="USDC"
                    required
                    disabled={submittingAdd}
                  />
                </div>
                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Decimals *</label>
                  <Input
                    mono
                    type="number"
                    min={0}
                    max={18}
                    value={form.tokenDecimals}
                    onChange={(e) => setForm((prev) => ({ ...prev, tokenDecimals: e.target.value }))}
                    placeholder="6"
                    required
                    disabled={submittingAdd}
                  />
                </div>
              </div>

              {/* Treasury & Confirmations */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-8 space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Treasury Address (optional)</label>
                  <Input
                    mono
                    value={form.treasuryAddress}
                    onChange={(e) => setForm((prev) => ({ ...prev, treasuryAddress: e.target.value }))}
                    placeholder="0x... (defaults to EVM treasury)"
                    disabled={submittingAdd}
                  />
                </div>
                <div className="sm:col-span-4 space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Confirmations *</label>
                  <Input
                    mono
                    type="number"
                    min={1}
                    value={form.confirmationThreshold}
                    onChange={(e) => setForm((prev) => ({ ...prev, confirmationThreshold: e.target.value }))}
                    placeholder="12"
                    required
                    disabled={submittingAdd}
                  />
                </div>
              </div>

              {/* Explorer & Color */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5">
                <div className="sm:col-span-6 space-y-1.5">
                  <label className="text-xs font-semibold text-foreground">Explorer Tx URL Template *</label>
                  <Input
                    mono
                    value={form.explorerTxUrlTemplate}
                    onChange={(e) => setForm((prev) => ({ ...prev, explorerTxUrlTemplate: e.target.value }))}
                    placeholder="https://basescan.org/tx/{txHash}"
                    required
                    disabled={submittingAdd}
                  />
                </div>
                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Explorer Name</label>
                  <Input
                    value={form.explorerName}
                    onChange={(e) => setForm((prev) => ({ ...prev, explorerName: e.target.value }))}
                    placeholder="BaseScan"
                    disabled={submittingAdd}
                  />
                </div>
                <div className="sm:col-span-3 space-y-1.5">
                  <label className="text-xs font-semibold text-muted-foreground">Accent Color</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(form.color) ? form.color : '#10B981'}
                      onChange={(e) => setForm((prev) => ({ ...prev, color: e.target.value }))}
                      disabled={submittingAdd}
                      className="h-10 w-10 rounded-xl border border-border/80 bg-card/60 p-1 cursor-pointer shrink-0"
                    />
                    <Input
                      mono
                      value={form.color}
                      onChange={(e) => setForm((prev) => ({ ...prev, color: e.target.value }))}
                      placeholder="#0052FF"
                      disabled={submittingAdd}
                    />
                  </div>
                </div>
              </div>

              {/* Initial Rollout Toggles */}
              <div className="rounded-xl border border-border/60 bg-muted/30 p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">Initial Rollout Controls</span>
                  <span className="text-[11px] text-muted-foreground">Deposit-Only recommended for new chains</span>
                </div>
                <div className="flex flex-wrap gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.enabled}
                      onChange={(e) => setForm((prev) => ({ ...prev, enabled: e.target.checked }))}
                      disabled={submittingAdd}
                      className="rounded border-border accent-emerald-500"
                    />
                    <span>Enable Chain</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.depositsEnabled}
                      onChange={(e) => setForm((prev) => ({ ...prev, depositsEnabled: e.target.checked }))}
                      disabled={submittingAdd}
                      className="rounded border-border accent-emerald-500"
                    />
                    <span>Deposits Enabled</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.withdrawalsEnabled}
                      onChange={(e) => setForm((prev) => ({ ...prev, withdrawalsEnabled: e.target.checked }))}
                      disabled={submittingAdd}
                      className="rounded border-border accent-emerald-500"
                    />
                    <span>Withdrawals Enabled</span>
                  </label>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border/50">
                <Button
                  type="button"
                  variant="outline"
                  disabled={submittingAdd}
                  onClick={() => setAddModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" variant="primary" loading={submittingAdd}>
                  {submittingAdd ? 'Verifying RPC & ERC-20...' : 'Verify & Add Chain'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
