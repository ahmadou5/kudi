'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  loadChainsState,
  loadListenerHealth,
  loadCustodySummary,
  toggleChainConfig,
  updateChainConfig,
  toggleChainToken,
  addChainToken,
  removeChainToken,
  setChainMode,
  addEvmChain,
  deleteCustomChain,
  testChainRpc,
  AdminChainItem,
  AdminChainToken,
  AdminCustodySummary,
  AdminListenerHealthResponse,
  AdminListenerHeartbeat,
  ChainMode,
  AddEvmChainPayload,
  UpdateChainPayload,
} from '@/lib/admin-data';
import { ChainLogo, TokenLogo } from '@/components/ui/ChainTokenLogo';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader, TableSkeleton } from '@/components/ui/skeleton';
import {
  PageReveal,
  StaggerItem,
  ToggleSwitch,
  CopyButton,
  ModalDialog,
  RelativeTime,
} from '@/components/motion/primitives';
import { formatRelativeTime, formatUSDC, truncateHash } from '@/lib/format';
import {
  CheckCircle2,
  Shield,
  AlertTriangle,
  Layers,
  Plus,
  Trash2,
  X,
  RefreshCw,
  Globe,
  Power,
  Zap,
  Coins,
  Pencil,
  Activity,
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
    color: '#0052FF',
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
    color: '#8247E5',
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
    color: '#28A0F0',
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
    color: '#FF0420',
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
    color: '#F0B90B',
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
    color: '#10B981',
  },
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
  withdrawalsEnabled: false,
};

function isDefaultChain(chain: AdminChainItem): boolean {
  if (typeof chain.isDefault === 'boolean') return chain.isDefault;
  const lower = chain.id.toLowerCase();
  return lower.includes('solana') || lower.includes('monad') || lower.includes('stellar');
}

function getRpcHost(rpcUrl: string): string {
  if (!rpcUrl) return 'Not configured';
  try {
    return new URL(rpcUrl).host;
  } catch {
    return rpcUrl;
  }
}

function findListenerHeartbeat(
  chain: AdminChainItem,
  health: AdminListenerHealthResponse | null
): AdminListenerHeartbeat | null {
  if (!health) return null;
  const candidates = [
    chain.id.toLowerCase(),
    (chain.shortName || '').toLowerCase(),
    chain.name.toLowerCase(),
    chain.type.toLowerCase(),
  ].filter(Boolean);

  for (const key of candidates) {
    if (health.chains[key]) return health.chains[key];
  }
  for (const [k, v] of Object.entries(health.chains)) {
    if (candidates.some((c) => k.includes(c) || c.includes(k))) {
      return v;
    }
  }
  for (const w of health.workers) {
    const wName = w.workerName.toLowerCase();
    const wChain = (w.chain || '').toLowerCase();
    if (
      candidates.some(
        (c) =>
          (wChain && (wChain === c || wChain.includes(c) || c.includes(wChain))) ||
          wName.includes(c)
      )
    ) {
      return w;
    }
  }
  return null;
}

type EditChainFormState = {
  name: string;
  rpcUrl: string;
  rpcUrlFallback: string;
  tokenContractAddress: string;
  treasuryAddress: string;
  confirmationThreshold: string;
  explorerTxUrlTemplate: string;
  minDeposit: string;
};

export default function ChainsConfigPage() {
  const [chains, setChains] = useState<AdminChainItem[]>([]);
  const [mode, setMode] = useState<ChainMode>('MULTI');
  const [listenerHealth, setListenerHealth] = useState<AdminListenerHealthResponse | null>(null);
  const [custodySummary, setCustodySummary] = useState<AdminCustodySummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [banner, setBanner] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [modeSwitching, setModeSwitching] = useState<string | null>(null);
  const [busyChainKey, setBusyChainKey] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmSuspendChain, setConfirmSuspendChain] = useState<AdminChainItem | null>(null);

  // Edit Chain modal state
  const [editingChain, setEditingChain] = useState<AdminChainItem | null>(null);
  const [editForm, setEditForm] = useState<EditChainFormState>({
    name: '',
    rpcUrl: '',
    rpcUrlFallback: '',
    tokenContractAddress: '',
    treasuryAddress: '',
    confirmationThreshold: '12',
    explorerTxUrlTemplate: '',
    minDeposit: '',
  });
  const [editRpcTesting, setEditRpcTesting] = useState(false);
  const [editRpcResult, setEditRpcResult] = useState<{
    ok: boolean;
    chainId?: number;
    latencyMs: number;
    error: string | null;
  } | null>(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  // Add EVM Chain modal state
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<string>('base');
  const [form, setForm] = useState<AddChainFormState>(EMPTY_FORM);
  const [rpcPlaceholder, setRpcPlaceholder] = useState<string>('https://mainnet.base.org');
  const [rpcTesting, setRpcTesting] = useState(false);
  const [rpcTestResult, setRpcTestResult] = useState<{
    ok: boolean;
    chainId?: number;
    latencyMs: number;
    error: string | null;
  } | null>(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  // Add Stablecoin to Chain modal state
  const [addTokenChain, setAddTokenChain] = useState<AdminChainItem | null>(null);
  const [tokenForm, setTokenForm] = useState({
    symbol: 'USDT',
    name: 'Tether USD',
    contractAddress: '',
    decimals: '6',
    depositsEnabled: true,
    withdrawalsEnabled: false,
  });
  const [submittingToken, setSubmittingToken] = useState(false);
  const [addTokenError, setAddTokenError] = useState<string | null>(null);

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
      const [state, health, custody] = await Promise.all([
        loadChainsState(),
        loadListenerHealth(),
        loadCustodySummary(),
      ]);
      setChains(state.chains);
      setMode(state.mode);
      setListenerHealth(health);
      setCustodySummary(custody);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const openEditModal = (chain: AdminChainItem) => {
    setEditingChain(chain);
    setEditError(null);
    setEditRpcResult(null);
    setEditForm({
      name: chain.name || '',
      rpcUrl: chain.rpcUrl || '',
      rpcUrlFallback: chain.rpcUrlFallback || '',
      tokenContractAddress: chain.tokenContractAddress || chain.contractAddress || '',
      treasuryAddress: chain.treasuryAddress || '',
      confirmationThreshold: String(chain.confirmationThreshold ?? 12),
      explorerTxUrlTemplate: chain.explorerTxUrlTemplate || '',
      minDeposit:
        chain.minDeposit !== undefined && chain.minDeposit !== null
          ? String(chain.minDeposit)
          : '',
    });
  };

  const handleEditTestRpc = async () => {
    if (!editForm.rpcUrl.trim()) return;
    setEditRpcTesting(true);
    setEditRpcResult(null);
    try {
      const res = await testChainRpc(
        editForm.rpcUrl.trim(),
        editingChain?.evmChainId ?? undefined
      );
      setEditRpcResult(res);
    } catch (err) {
      setEditRpcResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'RPC test failed',
      });
    } finally {
      setEditRpcTesting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingChain) return;
    setEditError(null);

    const name = editForm.name.trim();
    const rpcUrl = editForm.rpcUrl.trim();
    const rpcUrlFallback = editForm.rpcUrlFallback.trim();
    const tokenContractAddress = editForm.tokenContractAddress.trim();
    const treasuryAddress = editForm.treasuryAddress.trim();
    const confirmationThreshold = Number(editForm.confirmationThreshold);
    const explorerTxUrlTemplate = editForm.explorerTxUrlTemplate.trim();
    const minDepositRaw = editForm.minDeposit.trim();
    const minDeposit = minDepositRaw !== '' ? Number(minDepositRaw) : undefined;

    if (!name) return setEditError('Chain name is required.');
    if (rpcUrl && !/^https?:\/\/.+/.test(rpcUrl)) {
      return setEditError('Primary RPC URL must be a valid HTTP(S) URL.');
    }
    if (rpcUrlFallback && !/^https?:\/\/.+/.test(rpcUrlFallback)) {
      return setEditError('Fallback RPC URL must be a valid HTTP(S) URL.');
    }
    if (
      editingChain.type === 'EVM' &&
      tokenContractAddress &&
      !/^0x[a-fA-F0-9]{40}$/.test(tokenContractAddress)
    ) {
      return setEditError('Token contract address must be a valid 42-character 0x EVM address.');
    }
    if (
      editingChain.type === 'EVM' &&
      treasuryAddress &&
      !/^0x[a-fA-F0-9]{40}$/.test(treasuryAddress)
    ) {
      return setEditError('Treasury address must be a valid 42-character 0x EVM address.');
    }
    if (!Number.isInteger(confirmationThreshold) || confirmationThreshold < 1) {
      return setEditError('Confirmation threshold must be a positive integer.');
    }
    if (explorerTxUrlTemplate && !/^https?:\/\/.+/.test(explorerTxUrlTemplate)) {
      return setEditError('Explorer Tx URL template must be a valid HTTP(S) URL.');
    }
    if (minDeposit !== undefined && (!Number.isFinite(minDeposit) || minDeposit < 0)) {
      return setEditError('Minimum deposit must be a non-negative number.');
    }

    const payload: UpdateChainPayload = {
      name,
      ...(rpcUrl ? { rpcUrl } : {}),
      rpcUrlFallback: rpcUrlFallback || null,
      ...(tokenContractAddress ? { tokenContractAddress } : {}),
      treasuryAddress: treasuryAddress || null,
      confirmationThreshold,
      ...(explorerTxUrlTemplate ? { explorerTxUrlTemplate } : {}),
      ...(minDeposit !== undefined ? { minDeposit } : {}),
    };

    setSubmittingEdit(true);
    try {
      const res = await updateChainConfig(editingChain.id, payload);
      if (res.chains.length > 0) {
        setChains(res.chains);
        setMode(res.mode);
      } else {
        await fetchChains(true);
      }
      setEditingChain(null);
      showBanner('success', `Updated configuration for ${name}.`);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to update chain configuration.');
    } finally {
      setSubmittingEdit(false);
    }
  };

  useEffect(() => {
    void fetchChains(false);
  }, [fetchChains]);

  const handleTestRpc = async () => {
    if (!form.rpcUrl.trim()) return;
    setRpcTesting(true);
    setRpcTestResult(null);
    try {
      const expected = form.evmChainId ? Number(form.evmChainId) : undefined;
      const res = await testChainRpc(form.rpcUrl.trim(), expected);
      setRpcTestResult(res);
    } catch (err) {
      setRpcTestResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : 'RPC test failed',
      });
    } finally {
      setRpcTesting(false);
    }
  };

  const activeChains = chains.filter((c) => c.enabled);
  const activeCount = activeChains.length;
  const effectiveMode: ChainMode = activeCount <= 1 ? 'SINGLE' : mode;
  const singleActiveChainId = activeCount === 1 ? activeChains[0]?.id : null;

  const solanaChain = chains.find(
    (c) => c.type === 'SOLANA' || c.id.toLowerCase().includes('solana')
  );
  const monadChain = chains.find((c) => c.id.toLowerCase().includes('monad'));
  const stellarChain = chains.find(
    (c) => c.type === 'STELLAR' || c.id.toLowerCase().includes('stellar')
  );
  const customChains = chains.filter(
    (c) => c.id !== solanaChain?.id && c.id !== monadChain?.id && c.id !== stellarChain?.id
  );

  const handleModeSwitch = async (
    targetKey: string,
    payload: { mode: ChainMode; chainId?: string }
  ) => {
    setModeSwitching(targetKey);
    setBanner(null);
    try {
      const res = await setChainMode(payload);
      if (res.chains.length > 0) setChains(res.chains);
      else await fetchChains(true);
      setMode(res.mode);
      if (payload.mode === 'MULTI') {
        showBanner('success', 'Switched to Multi-Chain Mode — all configured chains enabled.');
      } else {
        const targetChain =
          res.chains.find((c) => c.id === payload.chainId) ||
          chains.find((c) => c.id === payload.chainId);
        showBanner(
          'success',
          `Switched to Single-Chain Mode (${targetChain?.shortName || targetChain?.name || payload.chainId} only).`
        );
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
        setChains((prev) =>
          prev.map((c) => (c.id === chain.id ? { ...c, enabled: !chain.enabled } : c))
        );
      }
      setMode(res.mode);
      setConfirmSuspendChain(null);
      showBanner(
        'success',
        `${chain.name} ${!chain.enabled ? 'enabled and polling' : 'suspended'}.`
      );
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : `Failed to update ${chain.name}.`);
    } finally {
      setBusyChainKey(null);
    }
  };

  const handleToggleRail = async (
    chain: AdminChainItem,
    field: 'depositsEnabled' | 'withdrawalsEnabled'
  ) => {
    const currentValue =
      field === 'depositsEnabled'
        ? chain.depositsEnabled ?? chain.enabled
        : chain.withdrawalsEnabled ?? chain.enabled;
    const nextValue = !currentValue;
    const actionKey = `${chain.id}:${field}`;
    setBusyChainKey(actionKey);
    setBanner(null);
    try {
      const res = await toggleChainConfig(chain.id, { [field]: nextValue });
      if (res.chains.length > 0) {
        setChains(res.chains);
      } else {
        setChains((prev) =>
          prev.map((c) => (c.id === chain.id ? { ...c, [field]: nextValue } : c))
        );
      }
      const label = field === 'depositsEnabled' ? 'Deposits' : 'Withdrawals';
      showBanner(
        'success',
        `${label} ${nextValue ? 'enabled' : 'paused'} for ${chain.shortName || chain.name}.`
      );
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : `Failed to update ${chain.name}.`);
    } finally {
      setBusyChainKey(null);
    }
  };

  const handleToggleToken = async (chain: AdminChainItem, token: AdminChainToken) => {
    const actionKey = `${chain.id}:token:${token.symbol}`;
    setBusyChainKey(actionKey);
    setBanner(null);
    try {
      const res = await toggleChainToken(chain.id, token.symbol, { enabled: !token.enabled });
      if (res.chains.length > 0) setChains(res.chains);
      else await fetchChains(true);
      showBanner(
        'success',
        `${token.symbol} ${!token.enabled ? 'enabled' : 'disabled'} on ${chain.shortName || chain.name}.`
      );
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : `Failed to toggle ${token.symbol}.`);
    } finally {
      setBusyChainKey(null);
    }
  };

  const handleRemoveToken = async (chain: AdminChainItem, token: AdminChainToken) => {
    const actionKey = `${chain.id}:token-del:${token.symbol}`;
    setBusyChainKey(actionKey);
    setBanner(null);
    try {
      const res = await removeChainToken(chain.id, token.symbol);
      if (res.chains.length > 0) setChains(res.chains);
      else await fetchChains(true);
      showBanner('success', `Removed ${token.symbol} from ${chain.shortName || chain.name}.`);
    } catch (err) {
      showBanner('error', err instanceof Error ? err.message : `Failed to remove ${token.symbol}.`);
    } finally {
      setBusyChainKey(null);
    }
  };

  const openAddTokenModal = (chain: AdminChainItem) => {
    setAddTokenChain(chain);
    setAddTokenError(null);
    setTokenForm({
      symbol: 'USDT',
      name: 'Tether USD',
      contractAddress: '',
      decimals: chain.type === 'STELLAR' ? '7' : '6',
      depositsEnabled: true,
      withdrawalsEnabled: false,
    });
  };

  const handleAddTokenSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addTokenChain) return;
    setAddTokenError(null);

    const symbol = tokenForm.symbol.trim().toUpperCase();
    const contractAddress = tokenForm.contractAddress.trim();
    const decimals = Number(tokenForm.decimals);

    if (!symbol) return setAddTokenError('Token symbol is required (e.g. USDT, USDC, AUSD).');
    if (!contractAddress) {
      return setAddTokenError(
        addTokenChain.type === 'STELLAR'
          ? 'Stellar G... issuer address is required.'
          : addTokenChain.type === 'SOLANA'
            ? 'Solana SPL mint address is required.'
            : 'ERC-20 contract address is required.'
      );
    }
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
      return setAddTokenError('Decimals must be an integer between 0 and 18.');
    }

    setSubmittingToken(true);
    try {
      const res = await addChainToken(addTokenChain.id, {
        symbol,
        name: tokenForm.name.trim() || symbol,
        contractAddress,
        decimals,
        enabled: true,
        depositsEnabled: tokenForm.depositsEnabled,
        withdrawalsEnabled: tokenForm.withdrawalsEnabled,
      });
      if (res.chains.length > 0) setChains(res.chains);
      else await fetchChains(true);
      setAddTokenChain(null);
      showBanner('success', `Added ${symbol} to ${addTokenChain.name}.`);
    } catch (err) {
      setAddTokenError(err instanceof Error ? err.message : 'Failed to add stablecoin.');
    } finally {
      setSubmittingToken(false);
    }
  };

  const handleDeleteChain = async (chain: AdminChainItem) => {
    const actionKey = `${chain.id}:delete`;
    setBusyChainKey(actionKey);
    setBanner(null);
    try {
      const res = await deleteCustomChain(chain.id);
      if (res.chains.length > 0) setChains(res.chains);
      else setChains((prev) => prev.filter((c) => c.id !== chain.id));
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
      color: preset.color,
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
      color: defaultPreset.color,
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
    if (!tokenSymbol) return setAddError('Token symbol is required (e.g. USDC).');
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
      return setAddError('Explorer Tx URL template must be a valid HTTP(S) URL.');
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
      withdrawalsEnabled: form.withdrawalsEnabled,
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
      showBanner(
        'success',
        `Added ${name} (eip155:${evmChainId}) — RPC & ${tokenSymbol} contract verified.`
      );
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Failed to verify RPC or add chain.');
    } finally {
      setSubmittingAdd(false);
    }
  };

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      {/* Page Header (was missing in baseline!) */}
      <PageHeader
        title="Chains & Custody"
        badge={
          <Badge variant={effectiveMode === 'MULTI' ? 'success' : 'warning'} dot>
            {activeCount} / {chains.length} ACTIVE
          </Badge>
        }
        subtitle="Manage deposit listener workers, RPC endpoints, per-chain rail toggles, and custody mode."
        actions={
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => fetchChains(true)}
              loading={refreshing}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Refresh</span>
            </Button>
            <Button size="sm" variant="primary" onClick={openAddModal}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add EVM Chain</span>
            </Button>
          </>
        }
      />

      {banner && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 animate-fade-in ${
            banner.tone === 'success'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
              : 'border-destructive/30 bg-destructive/10 text-red-700 dark:text-destructive'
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
            type="button"
            onClick={() => setBanner(null)}
            className="p-0.5 rounded hover:bg-secondary transition-colors shrink-0 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Global Chain Mode Bar (Flat card, single-row segmented control) */}
      <StaggerItem index={0}>
        <Card className="p-5">
          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <Layers className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <h2 className="font-mono text-[14px] font-bold text-foreground">
                  Global Chain Mode
                </h2>
                <Badge variant={effectiveMode === 'MULTI' ? 'success' : 'warning'} dot>
                  {effectiveMode === 'MULTI' ? 'MULTI-CHAIN' : 'SINGLE-CHAIN'}
                </Badge>
              </div>
              <p className="text-[11.5px] text-muted-foreground">
                Switch between multi-chain deposit routing and single-chain focus. At least one chain must stay active.
              </p>
            </div>

            <div className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5 gap-0.5 shrink-0">
              <button
                type="button"
                disabled={modeSwitching !== null || loading || chains.length === 0}
                onClick={() => handleModeSwitch('MULTI', { mode: 'MULTI' })}
                className={`rounded-md px-2.5 py-1.5 font-mono text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                  effectiveMode === 'MULTI' && activeCount === chains.length && chains.length > 1
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Multi-Chain (All)
              </button>
              {solanaChain && (
                <button
                  type="button"
                  disabled={modeSwitching !== null || loading}
                  onClick={() =>
                    handleModeSwitch(solanaChain.id, { mode: 'SINGLE', chainId: solanaChain.id })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-mono text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    effectiveMode === 'SINGLE' && singleActiveChainId === solanaChain.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ChainLogo chainId={solanaChain.id} name={solanaChain.name} logoUrl={solanaChain.logoUrl} color={solanaChain.color} size={14} />
                  <span>Solana Only</span>
                </button>
              )}
              {monadChain && (
                <button
                  type="button"
                  disabled={modeSwitching !== null || loading}
                  onClick={() =>
                    handleModeSwitch(monadChain.id, { mode: 'SINGLE', chainId: monadChain.id })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-mono text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    effectiveMode === 'SINGLE' && singleActiveChainId === monadChain.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ChainLogo chainId={monadChain.id} name={monadChain.name} logoUrl={monadChain.logoUrl} color={monadChain.color} size={14} />
                  <span>Monad Only</span>
                </button>
              )}
              {stellarChain && (
                <button
                  type="button"
                  disabled={modeSwitching !== null || loading}
                  onClick={() =>
                    handleModeSwitch(stellarChain.id, { mode: 'SINGLE', chainId: stellarChain.id })
                  }
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-mono text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    effectiveMode === 'SINGLE' && singleActiveChainId === stellarChain.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ChainLogo chainId={stellarChain.id} name={stellarChain.name} logoUrl={stellarChain.logoUrl} color={stellarChain.color} size={14} />
                  <span>Stellar Only</span>
                </button>
              )}
              {customChains.map((chain) => (
                <button
                  key={chain.id}
                  type="button"
                  disabled={modeSwitching !== null || loading}
                  onClick={() => handleModeSwitch(chain.id, { mode: 'SINGLE', chainId: chain.id })}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-mono text-[11px] font-bold transition-colors cursor-pointer disabled:opacity-50 ${
                    effectiveMode === 'SINGLE' && singleActiveChainId === chain.id
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <ChainLogo chainId={chain.id} name={chain.name} logoUrl={chain.logoUrl} color={chain.color} size={14} />
                  <span>{chain.shortName || chain.name} Only</span>
                </button>
              ))}
            </div>
          </div>
        </Card>
      </StaggerItem>

      {/* Active Deposit Listeners & RPC Endpoints (Flattened divider rows + ToggleSwitch) */}
      <StaggerItem index={1}>
        {loading ? (
          <TableSkeleton rows={3} />
        ) : (
          <Card
            noPadding
            className="overflow-hidden"
            title="Active Deposit Listeners & RPC Endpoints"
            subtitle="Config-driven listener workers ingest incoming stablecoin transfers and manage per-chain rails"
          >
            {chains.length === 0 ? (
              <EmptyState
                icon={Globe}
                title="No chains configured"
                description="Add an EVM chain or verify the backend admin API connection to manage active networks."
                action={
                  <Button size="sm" variant="primary" onClick={openAddModal}>
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add EVM Chain</span>
                  </Button>
                }
              />
            ) : (
              <div className="divide-y divide-border">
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
                      : chain.type === 'STELLAR'
                        ? `Stellar · ${chain.stellarNetwork === 'public' ? 'Mainnet' : 'Testnet'}`
                        : chain.evmChainId
                          ? `eip155:${chain.evmChainId}`
                          : 'EVM';
                  const rpcHost = getRpcHost(chain.rpcUrl);
                  const isDepositOnly = chain.enabled && depositsOn && !withdrawalsOn;
                  const chainTokens: AdminChainToken[] =
                    chain.tokens && chain.tokens.length > 0
                      ? chain.tokens
                      : [
                          {
                            symbol: tokenSymbol,
                            name: tokenSymbol,
                            contractAddress: chain.contractAddress || '',
                            decimals: tokenDecimals,
                            enabled: true,
                            depositsEnabled: depositsOn,
                            withdrawalsEnabled: withdrawalsOn,
                            isDefault: true,
                          },
                        ];
                  const enabledTokenCount = chainTokens.filter((t) => t.enabled).length;

                  return (
                    <div
                      key={chain.id}
                      className={`px-5 py-4 transition-colors hover:bg-muted/25 space-y-3.5 ${
                        !chain.enabled ? 'opacity-80' : ''
                      }`}
                    >
                      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                        {/* Left: Chain Identity, Logo, RPC & Addresses */}
                        <div className="space-y-2 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2.5">
                            <ChainLogo
                              chainId={chain.id}
                              name={chain.name}
                              logoUrl={chain.logoUrl}
                              color={chain.color}
                              size={28}
                            />
                            <span className="font-mono text-[15px] font-bold text-foreground">
                              {chain.name}
                            </span>
                            <Badge variant="silver">{chainIdBadge}</Badge>
                            {chain.gasSponsored && (
                              <Badge variant="success">
                                <Zap className="h-3 w-3 mr-0.5 inline" />
                                {chain.type === 'STELLAR' ? 'FEE-BUMP + CAP-33' : 'GAS SPONSORED'}
                              </Badge>
                            )}
                            {isDepositOnly && <Badge variant="warning">DEPOSIT-ONLY</Badge>}
                            {!isDefault && <Badge variant="secondary">Custom EVM</Badge>}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] font-mono text-muted-foreground">
                            <span title={chain.rpcUrl} className="truncate max-w-sm">
                              RPC: <span className="text-foreground">{rpcHost}</span>
                            </span>
                            <span className="tabular-nums">
                              Confs: <span className="text-foreground">{chain.confirmationThreshold}</span>
                            </span>
                            {chain.explorerName && (
                              <span>
                                Explorer: <span className="text-foreground">{chain.explorerName}</span>
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] font-mono text-muted-foreground">
                            {chain.contractAddress && (
                              <div className="flex items-center gap-1">
                                <span>Contract:</span>
                                <span
                                  className="text-foreground"
                                  title={chain.contractAddress}
                                >
                                  {truncateHash(chain.contractAddress, 8, 6)}
                                </span>
                                <CopyButton value={chain.contractAddress} label="Copy contract address" />
                              </div>
                            )}
                            {chain.treasuryAddress && (
                              <div className="flex items-center gap-1">
                                <span>Treasury:</span>
                                <span
                                  className="text-emerald-700 dark:text-emerald-400 font-bold"
                                  title={chain.treasuryAddress}
                                >
                                  {truncateHash(chain.treasuryAddress, 8, 6)}
                                </span>
                                <CopyButton value={chain.treasuryAddress} label="Copy treasury address" />
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Right: Live Listener Telemetry, Animated Toggle Switches, Edit & Enable/Suspend */}
                        <div className="flex flex-wrap items-center gap-4 shrink-0">
                          {(() => {
                            if (!chain.enabled) {
                              return (
                                <Badge variant="destructive" dot>
                                  SUSPENDED
                                </Badge>
                              );
                            }
                            const hb = findListenerHeartbeat(chain, listenerHealth);
                            if (!hb) {
                              return (
                                <Badge
                                  variant="warning"
                                  dot
                                  title="No WorkerHeartbeat received for this chain yet"
                                >
                                  NO HEARTBEAT
                                </Badge>
                              );
                            }
                            const statusUpper = hb.status.toUpperCase();
                            const isHealthy =
                              statusUpper === 'HEALTHY' ||
                              statusUpper === 'ONLINE' ||
                              statusUpper === 'ACTIVE';
                            const isStale = statusUpper === 'STALE' || statusUpper === 'DEGRADED';
                            const seenLabel = hb.lastHeartbeatAt
                              ? formatRelativeTime(hb.lastHeartbeatAt)
                              : 'never';
                            const tooltip = hb.lastError
                              ? `Worker: ${hb.workerName} · Errors: ${hb.errorCount ?? 0} · Last error: ${hb.lastError}`
                              : `Worker: ${hb.workerName} · Last heartbeat: ${seenLabel}${hb.lastBlock ? ` · Block ${hb.lastBlock}` : ''}`;

                            return (
                              <Badge
                                variant={isHealthy ? 'success' : isStale ? 'warning' : 'destructive'}
                                live={isHealthy}
                                dot={!isHealthy}
                                title={tooltip}
                              >
                                {isHealthy
                                  ? `POLLING · ${seenLabel}`
                                  : isStale
                                    ? `STALE · ${seenLabel}`
                                    : `ERROR${hb.errorCount ? ` (${hb.errorCount})` : ''}`}
                              </Badge>
                            );
                          })()}

                          <div className="flex items-center gap-4 border-l border-border pl-4">
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono text-muted-foreground">
                                Deposits
                              </span>
                              <ToggleSwitch
                                checked={Boolean(depositsOn && chain.enabled)}
                                disabled={!chain.enabled || busyChainKey !== null}
                                onChange={() => void handleToggleRail(chain, 'depositsEnabled')}
                                label={`Toggle deposits for ${chain.name}`}
                              />
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono text-muted-foreground">
                                Withdrawals
                              </span>
                              <ToggleSwitch
                                checked={Boolean(withdrawalsOn && chain.enabled)}
                                disabled={!chain.enabled || busyChainKey !== null}
                                onChange={() => void handleToggleRail(chain, 'withdrawalsEnabled')}
                                label={`Toggle withdrawals for ${chain.name}`}
                              />
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 border-l border-border pl-4">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyChainKey !== null}
                              onClick={() => openEditModal(chain)}
                              title={`Edit ${chain.name} configuration`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                              <span>Edit</span>
                            </Button>

                            <Button
                              size="sm"
                              variant={chain.enabled ? 'destructive' : 'success'}
                              loading={busyChainKey === `${chain.id}:enabled`}
                              disabled={busyChainKey !== null || isLastActive}
                              onClick={() =>
                                chain.enabled
                                  ? setConfirmSuspendChain(chain)
                                  : void handleToggleEnabled(chain)
                              }
                            >
                              <Power className="h-3.5 w-3.5" />
                              <span>{chain.enabled ? 'Suspend' : 'Enable'}</span>
                            </Button>

                            {isCustomEvm &&
                              (confirmDeleteId === chain.id ? (
                                <div className="flex items-center gap-1 rounded-lg border border-destructive/40 bg-destructive/10 px-2 py-1">
                                  <Button
                                    size="sm"
                                    variant="destructive"
                                    loading={busyChainKey === `${chain.id}:delete`}
                                    onClick={() => void handleDeleteChain(chain)}
                                    className="h-6 px-2 text-[10.5px]"
                                  >
                                    Confirm
                                  </Button>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="h-6 px-2 text-[10.5px]"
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
                                  title={`Delete custom chain ${chain.name}`}
                                  aria-label={`Delete custom chain ${chain.name}`}
                                  className="text-muted-foreground hover:text-destructive"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                              ))}
                          </div>
                        </div>
                      </div>

                      {/* Per-Chain Stablecoin Toggler Strip */}
                      <div className="pt-2.5 border-t border-border/60 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground mr-1">
                          <Coins className="h-3.5 w-3.5" />
                          Stablecoins ({enabledTokenCount}/{chainTokens.length})
                        </span>

                        {chainTokens.map((tok) => {
                          const isLastEnabledToken = chain.enabled && tok.enabled && enabledTokenCount <= 1;
                          return (
                            <div
                              key={`${chain.id}-${tok.symbol}`}
                              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-mono transition-colors ${
                                tok.enabled
                                  ? 'border-emerald-500/35 bg-emerald-500/8 text-foreground'
                                  : 'border-border bg-muted/30 text-muted-foreground opacity-75'
                              }`}
                            >
                              <TokenLogo symbol={tok.symbol} logoUrl={tok.logoUrl} size={18} />
                              <div className="flex flex-col leading-tight">
                                <span className="font-bold text-[11.5px]">
                                  {tok.symbol}
                                  <span className="text-[10px] font-normal text-muted-foreground ml-1">
                                    {tok.decimals}d
                                  </span>
                                </span>
                                {tok.contractAddress && (
                                  <span
                                    className="text-[9.5px] text-muted-foreground"
                                    title={tok.contractAddress}
                                  >
                                    {truncateHash(tok.contractAddress, 6, 4)}
                                  </span>
                                )}
                              </div>
                              <ToggleSwitch
                                checked={Boolean(tok.enabled)}
                                disabled={busyChainKey !== null || isLastEnabledToken}
                                onChange={() => void handleToggleToken(chain, tok)}
                                label={`Toggle ${tok.symbol} on ${chain.name}`}
                              />
                              {!tok.isDefault && (
                                <button
                                  type="button"
                                  disabled={busyChainKey !== null || isLastEnabledToken}
                                  onClick={() => void handleRemoveToken(chain, tok)}
                                  className="p-0.5 rounded text-muted-foreground hover:text-destructive transition-colors cursor-pointer disabled:opacity-40"
                                  title={`Remove ${tok.symbol} from ${chain.name}`}
                                  aria-label={`Remove ${tok.symbol} from ${chain.name}`}
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>
                          );
                        })}

                        <button
                          type="button"
                          disabled={busyChainKey !== null}
                          onClick={() => openAddTokenModal(chain)}
                          className="inline-flex items-center gap-1 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-[11px] font-mono text-muted-foreground hover:text-foreground hover:border-foreground/40 transition-colors cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="h-3 w-3" />
                          <span>Add Stablecoin</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        )}
      </StaggerItem>

      {/* Listener Worker Heartbeats Telemetry (SRS FR-8.7) */}
      {listenerHealth && listenerHealth.workers.length > 0 && (
        <StaggerItem index={2}>
          <Card
            noPadding
            className="overflow-hidden"
            title={
              <span className="inline-flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                <span>Deposit Listener Heartbeats</span>
              </span>
            }
            subtitle="Live WorkerHeartbeat telemetry reported by on-chain deposit listeners"
            headerAction={
              <div className="flex items-center gap-1.5">
                <Badge variant="success" dot>
                  {listenerHealth.healthyCount} healthy
                </Badge>
                {listenerHealth.staleCount > 0 && (
                  <Badge variant="warning" dot>
                    {listenerHealth.staleCount} stale
                  </Badge>
                )}
                {listenerHealth.errorCount > 0 && (
                  <Badge variant="destructive" dot>
                    {listenerHealth.errorCount} error
                  </Badge>
                )}
              </div>
            }
          >
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-[12px]">
                <thead className="border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-5 py-2.5">Worker</th>
                    <th className="px-3 py-2.5">Chain</th>
                    <th className="px-3 py-2.5 text-center">Status</th>
                    <th className="px-3 py-2.5 text-right">Last Block</th>
                    <th className="px-3 py-2.5 text-right">Errors</th>
                    <th className="px-5 py-2.5 text-right">Last Heartbeat</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {listenerHealth.workers.map((w) => {
                    const upper = w.status.toUpperCase();
                    const ok = upper === 'HEALTHY' || upper === 'ONLINE' || upper === 'ACTIVE';
                    const stale = upper === 'STALE' || upper === 'DEGRADED';
                    return (
                      <tr key={w.workerName} className="hover:bg-muted/30 transition-colors">
                        <td className="px-5 py-2.5 font-mono font-bold text-foreground">
                          <div>{w.workerName}</div>
                          {w.lastError && (
                            <div className="text-[10.5px] font-normal text-red-700 dark:text-destructive truncate max-w-md" title={w.lastError}>
                              {w.lastError}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-muted-foreground">
                          {w.chain || '—'}
                        </td>
                        <td className="px-3 py-2.5 text-center">
                          <Badge
                            variant={ok ? 'success' : stale ? 'warning' : 'destructive'}
                            live={ok}
                            dot={!ok}
                          >
                            {upper}
                          </Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-foreground">
                          {w.lastBlock !== null && w.lastBlock !== undefined ? String(w.lastBlock) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">
                          {w.errorCount ?? 0}
                        </td>
                        <td className="px-5 py-2.5 text-right font-mono text-[11px] text-muted-foreground">
                          {w.lastHeartbeatAt ? (
                            <RelativeTime value={w.lastHeartbeatAt} showAbsolute />
                          ) : (
                            'Never'
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        </StaggerItem>
      )}

      {/* Live Custody Architecture & Wallet Summary (SRS FR-2.10 & FR-8.8) */}
      <StaggerItem index={3}>
        <Card
          noPadding
          className="overflow-hidden"
          title={
            <span className="inline-flex items-center gap-2">
              <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>Custody Architecture &amp; Wallet Summary</span>
            </span>
          }
          subtitle="Live CustodyProvider operational mode, provisioned user wallets, aggregate balances, and unswept totals"
          headerAction={
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="success" dot>
                {custodySummary?.custodyTrack || 'Track A: Self-Custody'}
              </Badge>
              {custodySummary?.custodyProvider && (
                <Badge variant="outline">{custodySummary.custodyProvider}</Badge>
              )}
            </div>
          }
        >
          <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-border border-b border-border">
            <div className="p-4">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground block">
                Provisioned Wallets
              </span>
              <p className="font-mono text-xl font-bold text-foreground mt-1 tabular-nums">
                {(custodySummary?.totalWallets ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="p-4">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground block">
                User Ledger Float
              </span>
              <p className="font-mono text-xl font-bold text-foreground mt-1 tabular-nums">
                {formatUSDC(custodySummary?.totalUserBalanceUSDC ?? 0)}
              </p>
              {(custodySummary?.totalReservedUSDC ?? 0) > 0 && (
                <span className="font-mono text-[10px] text-muted-foreground">
                  +{formatUSDC(custodySummary?.totalReservedUSDC ?? 0)} reserved
                </span>
              )}
            </div>
            <div className="p-4">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground block">
                Aggregate Deposited
              </span>
              <p className="font-mono text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1 tabular-nums">
                {formatUSDC(custodySummary?.totalDepositedUSDC ?? 0)}
              </p>
            </div>
            <div className="p-4">
              <span className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground block">
                Unswept Exposure
              </span>
              <p className="font-mono text-xl font-bold text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
                {formatUSDC(custodySummary?.totalUnsweptUSDC ?? 0)}
              </p>
            </div>
          </div>

          {custodySummary && custodySummary.chains.length > 0 ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-[12px]">
                <thead className="border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-5 py-2.5">Chain</th>
                    <th className="px-3 py-2.5 text-right">User Wallets</th>
                    <th className="px-3 py-2.5 text-right">Deposited (USDC)</th>
                    <th className="px-3 py-2.5 text-right">Swept (USDC)</th>
                    <th className="px-3 py-2.5 text-right">Unswept (USDC)</th>
                    <th className="px-5 py-2.5">Treasury Vault</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {custodySummary.chains.map((row) => (
                    <tr key={row.chain} className="hover:bg-muted/30 transition-colors">
                      <td className="px-5 py-2.5 font-bold text-foreground capitalize">
                        <div className="inline-flex items-center gap-2">
                          <ChainLogo chainId={row.chain} name={row.chain} size={18} />
                          <span>{row.chain}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-foreground">
                        {row.walletCount.toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-foreground">
                        {formatUSDC(row.depositedUSDC)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatUSDC(row.sweptUSDC)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                        {formatUSDC(row.unsweptUSDC)}
                      </td>
                      <td className="px-5 py-2.5 font-mono text-[11px] text-muted-foreground">
                        {row.treasuryAddress ? (
                          <span className="inline-flex items-center gap-1">
                            <span title={row.treasuryAddress}>{truncateHash(row.treasuryAddress, 8, 6)}</span>
                            <CopyButton value={row.treasuryAddress} label={`Copy ${row.chain} treasury`} />
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="px-5 py-4 text-xs text-muted-foreground">
              Custody track is controlled by server deployment environment configuration (SRS §1.6: Track A Self-Custody / Track B Licensed VASP). Per-chain wallet telemetry appears here once wallets are indexed.
            </div>
          )}
        </Card>
      </StaggerItem>

      {/* Edit Chain Configuration Modal (SRS FR-2.8) */}
      <ModalDialog
        isOpen={Boolean(editingChain)}
        onClose={() => !submittingEdit && setEditingChain(null)}
        maxWidthClass="max-w-2xl"
        title={`Edit ${editingChain?.name || 'Chain'}`}
        subtitle={`Update runtime RPC endpoints, contracts, treasury, confirmations, and explorer URL for ${editingChain?.id || ''}.`}
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submittingEdit}
              onClick={() => setEditingChain(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="edit-chain-form"
              variant="primary"
              size="sm"
              loading={submittingEdit}
            >
              {submittingEdit ? 'Saving...' : 'Save Chain Changes'}
            </Button>
          </>
        }
      >
        <form id="edit-chain-form" onSubmit={handleEditSubmit} className="space-y-4">
          {editError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-red-700 dark:text-destructive font-medium flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{editError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Display Name *</label>
              <Input
                value={editForm.name}
                onChange={(e) => setEditForm((prev) => ({ ...prev, name: e.target.value }))}
                required
                disabled={submittingEdit}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Confirmation Threshold *</label>
              <Input
                mono
                type="number"
                min={1}
                value={editForm.confirmationThreshold}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, confirmationThreshold: e.target.value }))
                }
                required
                disabled={submittingEdit}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-mono text-foreground">Primary RPC URL</label>
                {editingChain?.type === 'EVM' && (
                  <button
                    type="button"
                    disabled={editRpcTesting || !editForm.rpcUrl.trim()}
                    onClick={() => void handleEditTestRpc()}
                    className="text-[10.5px] font-mono text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer"
                  >
                    {editRpcTesting ? 'Testing...' : 'Test RPC'}
                  </button>
                )}
              </div>
              <Input
                mono
                type="url"
                value={editForm.rpcUrl}
                onChange={(e) => {
                  setEditForm((prev) => ({ ...prev, rpcUrl: e.target.value }));
                  setEditRpcResult(null);
                }}
                placeholder="https://..."
                disabled={submittingEdit}
              />
              {editRpcResult && (
                <p
                  className={`text-[10.5px] font-mono ${
                    editRpcResult.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-destructive'
                  }`}
                >
                  {editRpcResult.ok
                    ? `OK · chainId ${editRpcResult.chainId} · ${editRpcResult.latencyMs}ms`
                    : `Failed · ${editRpcResult.error}`}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-muted-foreground">Fallback RPC URL</label>
              <Input
                mono
                type="url"
                value={editForm.rpcUrlFallback}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, rpcUrlFallback: e.target.value }))
                }
                placeholder="https://backup-rpc.example.com"
                disabled={submittingEdit}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Token Contract / Mint / Issuer</label>
              <Input
                mono
                value={editForm.tokenContractAddress}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, tokenContractAddress: e.target.value }))
                }
                placeholder="0x..."
                disabled={submittingEdit}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-muted-foreground">Treasury Address</label>
              <Input
                mono
                value={editForm.treasuryAddress}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, treasuryAddress: e.target.value }))
                }
                placeholder="0x..."
                disabled={submittingEdit}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-8 space-y-1">
              <label className="text-[11px] font-mono text-foreground">Explorer Tx URL Template</label>
              <Input
                mono
                value={editForm.explorerTxUrlTemplate}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, explorerTxUrlTemplate: e.target.value }))
                }
                placeholder="https://basescan.org/tx/{txHash}"
                disabled={submittingEdit}
              />
            </div>
            <div className="sm:col-span-4 space-y-1">
              <label className="text-[11px] font-mono text-muted-foreground">Min Deposit (USDC)</label>
              <Input
                mono
                type="number"
                step="0.01"
                min={0}
                value={editForm.minDeposit}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, minDeposit: e.target.value }))
                }
                placeholder="Optional"
                disabled={submittingEdit}
              />
            </div>
          </div>
        </form>
      </ModalDialog>

      {/* Suspend Confirmation Modal */}
      <ModalDialog
        isOpen={Boolean(confirmSuspendChain)}
        onClose={() => setConfirmSuspendChain(null)}
        maxWidthClass="max-w-md"
        title={`Suspend ${confirmSuspendChain?.name}?`}
        subtitle="Listener worker & deposit polling will pause immediately"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmSuspendChain(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              loading={Boolean(confirmSuspendChain && busyChainKey === `${confirmSuspendChain.id}:enabled`)}
              onClick={() => confirmSuspendChain && void handleToggleEnabled(confirmSuspendChain)}
            >
              Confirm Suspend
            </Button>
          </>
        }
      >
        <p className="text-xs text-muted-foreground leading-relaxed">
          Suspending this chain stops incoming deposit indexing and disables customer withdrawals on{' '}
          <strong className="text-foreground">{confirmSuspendChain?.name}</strong> until re-enabled.
        </p>
      </ModalDialog>

      {/* Add EVM Chain Modal (Sticky header & footer — fixes clipped submit button!) */}
      <ModalDialog
        isOpen={addModalOpen}
        onClose={() => !submittingAdd && setAddModalOpen(false)}
        maxWidthClass="max-w-2xl"
        title="Add EVM Chain"
        subtitle="Configure a new EVM network. The backend verifies RPC liveness, chain ID, and ERC-20 metadata before saving."
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submittingAdd}
              onClick={() => setAddModalOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-evm-chain-form"
              variant="primary"
              size="sm"
              loading={submittingAdd}
            >
              {submittingAdd ? 'Verifying RPC...' : 'Verify & Add Chain'}
            </Button>
          </>
        }
      >
        <form id="add-evm-chain-form" onSubmit={handleAddSubmit} className="space-y-4">
          {/* Preset Chips */}
          <div className="space-y-2">
            <span className="text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground block">
              Quick-Fill Presets
            </span>
            <div className="flex flex-wrap gap-1.5">
              {EVM_PRESETS.map((preset) => {
                const active = selectedPreset === preset.key;
                return (
                  <button
                    key={preset.key}
                    type="button"
                    disabled={submittingAdd}
                    onClick={() => applyPreset(preset)}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-mono font-bold border transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'border-emerald-600/50 bg-emerald-500/12 text-emerald-800 dark:border-emerald-500/50 dark:text-emerald-400'
                        : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <ChainLogo chainId={preset.id || preset.key} name={preset.label} color={preset.color} size={16} />
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          {addError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-red-700 dark:text-destructive font-medium flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{addError}</span>
            </div>
          )}

          {/* Identity Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Chain Name *</label>
              <Input
                value={form.name}
                onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                placeholder="Base"
                required
                disabled={submittingAdd}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Short Name *</label>
              <Input
                value={form.shortName}
                onChange={(e) => setForm((prev) => ({ ...prev, shortName: e.target.value }))}
                placeholder="Base"
                required
                disabled={submittingAdd}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Slug ID *</label>
              <Input
                mono
                value={form.id}
                onChange={(e) => setForm((prev) => ({ ...prev, id: e.target.value.toLowerCase() }))}
                placeholder="base"
                required
                disabled={submittingAdd}
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">EVM Chain ID *</label>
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-mono text-foreground">Primary RPC URL *</label>
                <button
                  type="button"
                  disabled={rpcTesting || !form.rpcUrl.trim()}
                  onClick={() => void handleTestRpc()}
                  className="text-[10.5px] font-mono text-emerald-700 dark:text-emerald-400 hover:underline disabled:opacity-40 cursor-pointer"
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
                <p
                  className={`text-[10.5px] font-mono ${
                    rpcTestResult.ok
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-700 dark:text-destructive'
                  }`}
                >
                  {rpcTestResult.ok
                    ? `OK · chainId ${rpcTestResult.chainId} · ${rpcTestResult.latencyMs}ms`
                    : `Failed · ${rpcTestResult.error}`}
                </p>
              )}
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-muted-foreground">
                Fallback RPC URL (optional)
              </label>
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
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6 space-y-1">
              <label className="text-[11px] font-mono text-foreground">ERC-20 Token Contract *</label>
              <Input
                mono
                value={form.tokenContractAddress}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tokenContractAddress: e.target.value }))
                }
                placeholder="0x..."
                required
                disabled={submittingAdd}
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] font-mono text-foreground">Symbol *</label>
              <Input
                mono
                value={form.tokenSymbol}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tokenSymbol: e.target.value.toUpperCase() }))
                }
                placeholder="USDC"
                required
                disabled={submittingAdd}
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] font-mono text-foreground">Decimals *</label>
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
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-8 space-y-1">
              <label className="text-[11px] font-mono text-muted-foreground">
                Treasury Address (optional)
              </label>
              <Input
                mono
                value={form.treasuryAddress}
                onChange={(e) => setForm((prev) => ({ ...prev, treasuryAddress: e.target.value }))}
                placeholder="0x... (defaults to EVM treasury)"
                disabled={submittingAdd}
              />
            </div>
            <div className="sm:col-span-4 space-y-1">
              <label className="text-[11px] font-mono text-foreground">Confirmations *</label>
              <Input
                mono
                type="number"
                min={1}
                value={form.confirmationThreshold}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, confirmationThreshold: e.target.value }))
                }
                placeholder="12"
                required
                disabled={submittingAdd}
              />
            </div>
          </div>

          {/* Explorer & Color */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6 space-y-1">
              <label className="text-[11px] font-mono text-foreground">
                Explorer Tx URL Template *
              </label>
              <Input
                mono
                value={form.explorerTxUrlTemplate}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, explorerTxUrlTemplate: e.target.value }))
                }
                placeholder="https://basescan.org/tx/{txHash}"
                required
                disabled={submittingAdd}
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] font-mono text-muted-foreground">Explorer Name</label>
              <Input
                value={form.explorerName}
                onChange={(e) => setForm((prev) => ({ ...prev, explorerName: e.target.value }))}
                placeholder="BaseScan"
                disabled={submittingAdd}
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] font-mono text-muted-foreground">Accent Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={/^#[0-9a-fA-F]{6}$/.test(form.color) ? form.color : '#10B981'}
                  onChange={(e) => setForm((prev) => ({ ...prev, color: e.target.value }))}
                  disabled={submittingAdd}
                  className="h-9 w-9 rounded-md border border-input bg-background p-1 cursor-pointer shrink-0"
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
          <div className="border-t border-border pt-3 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] font-mono text-muted-foreground">
              Initial Rollout (Deposit-Only recommended)
            </span>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <ToggleSwitch
                  checked={form.enabled}
                  disabled={submittingAdd}
                  onChange={(v) => setForm((prev) => ({ ...prev, enabled: v }))}
                  label="Enable chain on creation"
                />
                <span>Enable</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <ToggleSwitch
                  checked={form.depositsEnabled}
                  disabled={submittingAdd}
                  onChange={(v) => setForm((prev) => ({ ...prev, depositsEnabled: v }))}
                  label="Enable deposits on creation"
                />
                <span>Deposits</span>
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
                <ToggleSwitch
                  checked={form.withdrawalsEnabled}
                  disabled={submittingAdd}
                  onChange={(v) => setForm((prev) => ({ ...prev, withdrawalsEnabled: v }))}
                  label="Enable withdrawals on creation"
                />
                <span>Withdrawals</span>
              </label>
            </div>
          </div>
        </form>
      </ModalDialog>

      {/* Add Stablecoin to Chain Modal */}
      <ModalDialog
        isOpen={Boolean(addTokenChain)}
        onClose={() => !submittingToken && setAddTokenChain(null)}
        maxWidthClass="max-w-lg"
        title={`Add Stablecoin to ${addTokenChain?.name || ''}`}
        subtitle={
          addTokenChain?.type === 'STELLAR'
            ? 'Provide a Stellar asset code and 56-char G... issuer address.'
            : addTokenChain?.type === 'SOLANA'
              ? 'Provide an SPL token symbol and base58 mint address.'
              : 'Provide an ERC-20 token symbol and 0x contract address.'
        }
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={submittingToken}
              onClick={() => setAddTokenChain(null)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              form="add-chain-token-form"
              variant="primary"
              size="sm"
              loading={submittingToken}
            >
              {submittingToken ? 'Adding...' : 'Add Stablecoin'}
            </Button>
          </>
        }
      >
        <form id="add-chain-token-form" onSubmit={handleAddTokenSubmit} className="space-y-4">
          <div className="flex flex-wrap gap-1.5">
            {[
              { symbol: 'USDC', name: 'USD Coin' },
              { symbol: 'USDT', name: 'Tether USD' },
              { symbol: 'AUSD', name: 'Agora USD' },
              { symbol: 'EURC', name: 'Euro Coin' },
            ].map((preset) => (
              <button
                key={preset.symbol}
                type="button"
                onClick={() =>
                  setTokenForm((prev) => ({ ...prev, symbol: preset.symbol, name: preset.name }))
                }
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-mono font-bold border transition-colors cursor-pointer ${
                  tokenForm.symbol === preset.symbol
                    ? 'border-emerald-600/50 bg-emerald-500/12 text-emerald-800 dark:text-emerald-400'
                    : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                }`}
              >
                <TokenLogo symbol={preset.symbol} size={14} />
                {preset.symbol}
              </button>
            ))}
          </div>

          {addTokenError && (
            <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-red-700 dark:text-destructive font-medium flex items-start gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{addTokenError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Symbol *</label>
              <Input
                value={tokenForm.symbol}
                onChange={(e) => setTokenForm((prev) => ({ ...prev, symbol: e.target.value.toUpperCase() }))}
                placeholder="USDT"
                required
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-mono text-foreground">Decimals *</label>
              <Input
                type="number"
                min={0}
                max={18}
                value={tokenForm.decimals}
                onChange={(e) => setTokenForm((prev) => ({ ...prev, decimals: e.target.value }))}
                required
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-mono text-foreground">
              {addTokenChain?.type === 'STELLAR'
                ? 'Asset Issuer (G...) *'
                : addTokenChain?.type === 'SOLANA'
                  ? 'SPL Mint Address *'
                  : 'ERC-20 Contract Address *'}
            </label>
            <Input
              value={tokenForm.contractAddress}
              onChange={(e) => setTokenForm((prev) => ({ ...prev, contractAddress: e.target.value }))}
              placeholder={
                addTokenChain?.type === 'STELLAR'
                  ? 'GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN'
                  : addTokenChain?.type === 'SOLANA'
                    ? 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'
                    : '0x...'
              }
              required
            />
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <ToggleSwitch
                checked={tokenForm.depositsEnabled}
                disabled={submittingToken}
                onChange={(v) => setTokenForm((prev) => ({ ...prev, depositsEnabled: v }))}
                label="Enable deposits for this token"
              />
              <span>Deposits</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <ToggleSwitch
                checked={tokenForm.withdrawalsEnabled}
                disabled={submittingToken}
                onChange={(v) => setTokenForm((prev) => ({ ...prev, withdrawalsEnabled: v }))}
                label="Enable withdrawals for this token"
              />
              <span>Withdrawals</span>
            </label>
          </div>
        </form>
      </ModalDialog>
    </PageReveal>
  );
}
