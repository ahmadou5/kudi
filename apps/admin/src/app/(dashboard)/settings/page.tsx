'use client';

import React, { Suspense, useState, useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion, useReducedMotion } from 'framer-motion';
import {
  loadSystemSettings,
  loadMaintenanceConfig,
  updateMaintenanceConfig,
  loadIdentityProviderConfig,
  updateIdentityProviderConfig,
  loadSweepConfig,
  updateSweepConfig,
  updateComplianceLimits,
  updateFailoverConfig,
  loadDrips,
  loadTreasury,
  loadSweepHealth,
  loadFeeConfig,
  updateFeeConfig,
  loadPayoutRails,
  loadChainsState,
  AdminSettings,
  AdminSweepConfig,
  AdminIdentityProviderConfig,
  AdminFeeConfig,
  AdminPayoutRail,
  AdminChainItem,
  DripLedger,
  TreasurySnapshot,
  SweepHealth,
} from '@/lib/admin-data';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { ConfirmActionModal } from '@/components/ui/ConfirmActionModal';
import { SegmentedDistributionBar } from '@/components/ui/charts';
import { PageHeader, Skeleton, TableSkeleton } from '@/components/ui/skeleton';
import {
  PageReveal,
  LiveDot,
  CopyButton,
  RelativeTime,
  ToggleSwitch,
  MOTION_DURATION,
  MOTION_EASE,
} from '@/components/motion/primitives';
import {
  formatNGN,
  formatUSDC,
  truncateHash,
  getChainNativeSymbol,
  getExplorerAddressUrl,
  getExplorerTxUrl,
} from '@/lib/format';
import {
  Server,
  Database,
  Activity,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Power,
  PowerOff,
  Zap,
  ShieldCheck,
  Building2,
  ExternalLink,
  Search,
  Sliders,
  Coins,
  FileText,
  Percent,
  X,
} from 'lucide-react';

type SettingsTab = 'general' | 'fees' | 'treasury' | 'compliance' | 'infra' | 'audit';

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string; Icon: React.ElementType }> = [
  { id: 'general', label: 'General & Maintenance', Icon: Sliders },
  { id: 'fees', label: 'Withdrawal Fees', Icon: Percent },
  { id: 'treasury', label: 'Treasury & Sweeps', Icon: Coins },
  { id: 'compliance', label: 'Compliance & KYC', Icon: ShieldCheck },
  { id: 'infra', label: 'Infrastructure', Icon: Server },
  { id: 'audit', label: 'Audit Log', Icon: FileText },
];

function SettingsPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const reduced = useReducedMotion();

  const tabParam = searchParams.get('tab') as SettingsTab | null;
  const activeTab: SettingsTab =
    tabParam && SETTINGS_TABS.some((t) => t.id === tabParam) ? tabParam : 'general';

  const setActiveTab = (tab: SettingsTab) => {
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', tab);
    router.replace(`/settings?${params.toString()}`, { scroll: false });
  };

  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);

  // Maintenance state
  const [maintenanceEnabled, setMaintenanceEnabled] = useState(false);
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    "We're currently upgrading Metropolis to bring you improved performance and security. Services will resume shortly."
  );
  const [savedMaintenanceMessage, setSavedMaintenanceMessage] = useState(
    "We're currently upgrading Metropolis to bring you improved performance and security. Services will resume shortly."
  );
  const [maintenanceDuration, setMaintenanceDuration] = useState<number | ''>(30);
  const [savedMaintenanceDuration, setSavedMaintenanceDuration] = useState<number | ''>(30);
  const [maintenanceUpdatedAt, setMaintenanceUpdatedAt] = useState<string | null>(null);
  const [maintenanceConfirmModal, setMaintenanceConfirmModal] = useState(false);
  const [maintenanceSaving, setMaintenanceSaving] = useState(false);

  // Identity provider state
  const [identityProvider, setIdentityProvider] = useState<'DOJAH' | 'SUMSUB' | null>(null);
  const [identitySelected, setIdentitySelected] = useState<'DOJAH' | 'SUMSUB' | null>(null);
  const [identitySource, setIdentitySource] = useState<string>('none');
  const [identityConfigured, setIdentityConfigured] = useState<{ DOJAH: boolean; SUMSUB: boolean }>({
    DOJAH: false,
    SUMSUB: false,
  });
  const [identityUpdatedAt, setIdentityUpdatedAt] = useState<string | null>(null);

  // Withdrawal Fee config state (Fiat NGN + Crypto USDC + per-chain overrides)
  const [fiatFlatNGN, setFiatFlatNGN] = useState('20');
  const [fiatPercent, setFiatPercent] = useState('0');
  const [fiatMinNGN, setFiatMinNGN] = useState('0');
  const [fiatMaxNGN, setFiatMaxNGN] = useState('');
  const [cryptoFlatUSDC, setCryptoFlatUSDC] = useState('0.01');
  const [cryptoPercent, setCryptoPercent] = useState('0');
  const [cryptoMinUSDC, setCryptoMinUSDC] = useState('0');
  const [cryptoMaxUSDC, setCryptoMaxUSDC] = useState('');
  const [solanaFlatOverride, setSolanaFlatOverride] = useState('');
  const [monadFlatOverride, setMonadFlatOverride] = useState('');
  const [stellarFlatOverride, setStellarFlatOverride] = useState('');
  const [feeUpdatedAt, setFeeUpdatedAt] = useState<string | null>(null);
  const [feeSaving, setFeeSaving] = useState(false);
  const [feeBanner, setFeeBanner] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [identityWarning, setIdentityWarning] = useState<string | null>(null);
  const [identitySaving, setIdentitySaving] = useState(false);

  // Operational states
  const [rails, setRails] = useState<AdminPayoutRail[]>([]);
  const [chains, setChains] = useState<AdminChainItem[]>([]);
  const [autoFailover, setAutoFailover] = useState(true);
  const [tier1Limit, setTier1Limit] = useState('50000');
  const [savedTier1Limit, setSavedTier1Limit] = useState('50000');
  const [dailyLimit, setDailyLimit] = useState('5000000');
  const [savedDailyLimit, setSavedDailyLimit] = useState('5000000');
  const [notice, setNotice] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  // Sweep state
  const [sweepMode, setSweepMode] = useState<'AUTO' | 'SPONSORED'>('AUTO');
  const [savedSweepMode, setSavedSweepMode] = useState<'AUTO' | 'SPONSORED'>('AUTO');
  const [storedSweepModeRaw, setStoredSweepModeRaw] = useState<string | null>(null);
  const [gasPaymentMode, setGasPaymentMode] = useState<'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER'>(
    'TREASURY_FEE_PAYER'
  );
  const [savedGasPaymentMode, setSavedGasPaymentMode] = useState<'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER'>(
    'TREASURY_FEE_PAYER'
  );
  const [effectiveMode, setEffectiveMode] = useState<string | null>(null);
  const [sweepReceipt, setSweepReceipt] = useState<AdminSweepConfig['receipt']>(null);
  const [sweepAuditId, setSweepAuditId] = useState<string | null>(null);
  const [sweepSaving, setSweepSaving] = useState(false);
  const [sweepUpdatedAt, setSweepUpdatedAt] = useState<string | null>(null);

  // Treasury + drip + sweep health
  const [treasury, setTreasury] = useState<TreasurySnapshot | null>(null);
  const [dripLedger, setDripLedger] = useState<DripLedger | null>(null);
  const [sweepHealth, setSweepHealth] = useState<SweepHealth | null>(null);

  // Audit Log search & filter
  const [auditSearch, setAuditSearch] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState<string>('ALL');

  // Confirmation modal state
  const [confirmModalConfig, setConfirmModalConfig] = useState<{
    isOpen: boolean;
    title: string;
    description: string;
    variant?: 'primary' | 'destructive' | 'warning';
    onConfirm: () => void | Promise<void>;
  }>({
    isOpen: false,
    title: '',
    description: '',
    onConfirm: () => {},
  });

  function applyIdentityConfig(data: AdminIdentityProviderConfig | null) {
    if (!data) return;
    if (data.provider === 'DOJAH' || data.provider === 'SUMSUB') setIdentityProvider(data.provider);
    if (data.selected === 'DOJAH' || data.selected === 'SUMSUB') setIdentitySelected(data.selected);
    if (data.source) setIdentitySource(data.source);
    if (data.configured) setIdentityConfigured(data.configured);
    setIdentityUpdatedAt(data.updatedAt ?? null);
    setIdentityWarning(data.warning ?? null);
  }

  useEffect(() => {
    Promise.all([
      loadSystemSettings(),
      loadMaintenanceConfig(),
      loadSweepConfig(),
      loadTreasury(),
      loadDrips(),
      loadSweepHealth(),
      loadIdentityProviderConfig(),
      loadFeeConfig(),
      loadPayoutRails(),
      loadChainsState(),
    ]).then(
      ([
        systemData,
        maintData,
        sweepData,
        treasuryData,
        dripsData,
        healthData,
        identityData,
        feeData,
        railsData,
        chainsData,
      ]) => {
        setSettings(systemData);
        setRails(railsData);
        setChains(chainsData.chains);
        setAutoFailover(systemData.autoFailoverEnabled);
        const t1Str = String(systemData.tier1DailyLimitNGN ?? 50000);
        setTier1Limit(t1Str);
        setSavedTier1Limit(t1Str);
        const limitStr = systemData.maxDailySpendLimitNGN.toString();
        setDailyLimit(limitStr);
        setSavedDailyLimit(limitStr);
        setTreasury(treasuryData);
        setDripLedger(dripsData);
        setSweepHealth(healthData);
        applyIdentityConfig(identityData);

        if (feeData) {
          setFiatFlatNGN(String(feeData.fiatWithdrawal?.flatNGN ?? 20));
          setFiatPercent(String(feeData.fiatWithdrawal?.percent ?? 0));
          setFiatMinNGN(String(feeData.fiatWithdrawal?.minNGN ?? 0));
          setFiatMaxNGN(feeData.fiatWithdrawal?.maxNGN != null ? String(feeData.fiatWithdrawal.maxNGN) : '');
          setCryptoFlatUSDC(String(feeData.cryptoWithdrawal?.flatUSDC ?? 0.01));
          setCryptoPercent(String(feeData.cryptoWithdrawal?.percent ?? 0));
          setCryptoMinUSDC(String(feeData.cryptoWithdrawal?.minUSDC ?? 0));
          setCryptoMaxUSDC(feeData.cryptoWithdrawal?.maxUSDC != null ? String(feeData.cryptoWithdrawal.maxUSDC) : '');
          const ov = feeData.cryptoWithdrawal?.chainOverrides || {};
          setSolanaFlatOverride(ov.solana?.flatUSDC !== undefined ? String(ov.solana.flatUSDC) : '');
          setMonadFlatOverride(ov.monad?.flatUSDC !== undefined ? String(ov.monad.flatUSDC) : '');
          setStellarFlatOverride(ov.stellar?.flatUSDC !== undefined ? String(ov.stellar.flatUSDC) : '');
          if (feeData.updatedAt) setFeeUpdatedAt(feeData.updatedAt);
        }

        if (maintData) {
          setMaintenanceEnabled(Boolean(maintData.enabled));
          if (maintData.message) {
            setMaintenanceMessage(maintData.message);
            setSavedMaintenanceMessage(maintData.message);
          }
          if (typeof maintData.estimatedMinutes === 'number') {
            setMaintenanceDuration(maintData.estimatedMinutes);
            setSavedMaintenanceDuration(maintData.estimatedMinutes);
          }
          if (maintData.updatedAt) setMaintenanceUpdatedAt(maintData.updatedAt);
        }

        if (sweepData) {
          setStoredSweepModeRaw(sweepData.mode || null);
          if (sweepData.mode === 'AUTO' || sweepData.mode === 'SPONSORED') {
            setSweepMode(sweepData.mode);
            setSavedSweepMode(sweepData.mode);
          }
          const resolvedGas: 'PRIVY_SPONSOR' | 'TREASURY_FEE_PAYER' =
            sweepData.gasPaymentMode === 'PRIVY_SPONSOR'
              ? 'PRIVY_SPONSOR'
              : 'TREASURY_FEE_PAYER';
          setGasPaymentMode(resolvedGas);
          setSavedGasPaymentMode(resolvedGas);
          if (sweepData.effectiveMode) setEffectiveMode(sweepData.effectiveMode);
          if (sweepData.receipt) {
            setSweepReceipt(sweepData.receipt);
            if (sweepData.auditId) setSweepAuditId(sweepData.auditId);
          }
          if (sweepData.updatedAt) setSweepUpdatedAt(sweepData.updatedAt);
        }

        setLoading(false);
      }
    );
  }, []);

  const hasUnsavedChanges =
    maintenanceMessage !== savedMaintenanceMessage ||
    maintenanceDuration !== savedMaintenanceDuration ||
    tier1Limit !== savedTier1Limit ||
    dailyLimit !== savedDailyLimit ||
    sweepMode !== savedSweepMode ||
    gasPaymentMode !== savedGasPaymentMode;

  const auditActions = useMemo(() => {
    const logs = settings?.auditLogs ?? [];
    return Array.from(new Set(logs.map((l) => l.action).filter(Boolean)));
  }, [settings?.auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    const logs = settings?.auditLogs ?? [];
    return logs.filter((log) => {
      if (auditActionFilter !== 'ALL' && log.action !== auditActionFilter) return false;
      if (auditSearch.trim()) {
        const q = auditSearch.toLowerCase();
        return (
          log.adminEmail.toLowerCase().includes(q) ||
          log.action.toLowerCase().includes(q) ||
          log.details.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [settings?.auditLogs, auditActionFilter, auditSearch]);

  const requestSweepConfigSave = () => {
    setConfirmModalConfig({
      isOpen: true,
      title: `Update Sweep Gas Policy to ${sweepMode} / ${gasPaymentMode}`,
      description: `Switch sweep policy to ${sweepMode} with gas payment ${gasPaymentMode}? This affects on-chain sweeps for customer deposit wallets.`,
      variant: 'warning',
      onConfirm: async () => {
        setSweepSaving(true);
        setConfirmLoading(true);
        setPageError(null);
        setNotice(null);
        try {
          const res = await updateSweepConfig(sweepMode, gasPaymentMode);
          if (res.mode === 'AUTO' || res.mode === 'SPONSORED') {
            setSweepMode(res.mode);
            setSavedSweepMode(res.mode);
          }
          if (res.gasPaymentMode === 'PRIVY_SPONSOR' || res.gasPaymentMode === 'TREASURY_FEE_PAYER') {
            setGasPaymentMode(res.gasPaymentMode);
            setSavedGasPaymentMode(res.gasPaymentMode);
          }
          if (res.effectiveMode) setEffectiveMode(res.effectiveMode);
          setSweepReceipt(res.receipt || null);
          setSweepAuditId(res.auditId || null);
          setSweepUpdatedAt(res.updatedAt || new Date().toISOString());
          setNotice(`Sweep gas policy updated: ${res.mode} / ${res.gasPaymentMode}.`);
          setTimeout(() => setNotice(null), 5000);
        } catch (err: unknown) {
          setPageError(
            'Failed to update sweep gas policy: ' +
              (err instanceof Error ? err.message : String(err))
          );
        } finally {
          setSweepSaving(false);
          setConfirmLoading(false);
          setConfirmModalConfig((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const confirmToggleMaintenance = async () => {
    const nextState = !maintenanceEnabled;
    setMaintenanceSaving(true);
    setPageError(null);
    setNotice(null);
    try {
      const res = await updateMaintenanceConfig({
        enabled: nextState,
        message: maintenanceMessage,
        estimatedMinutes: maintenanceDuration === '' ? null : Number(maintenanceDuration),
      });
      setMaintenanceEnabled(Boolean(res.enabled));
      setSavedMaintenanceMessage(res.message ?? maintenanceMessage);
      setSavedMaintenanceDuration(
        typeof res.estimatedMinutes === 'number' ? res.estimatedMinutes : maintenanceDuration
      );
      setMaintenanceUpdatedAt(res.updatedAt || new Date().toISOString());
      setNotice(
        `Maintenance mode ${res.enabled ? 'ENABLED (blocking customer actions)' : 'DISABLED (services restored)'}.`
      );
      setTimeout(() => setNotice(null), 5000);
    } catch (err: unknown) {
      setPageError(
        'Failed to update maintenance mode: ' +
          (err instanceof Error ? err.message : String(err))
      );
    } finally {
      setMaintenanceSaving(false);
      setMaintenanceConfirmModal(false);
    }
  };

  const requestIdentityProviderSwitch = (target: 'DOJAH' | 'SUMSUB') => {
    if (target === identityProvider || identitySaving) return;
    const label = target === 'DOJAH' ? 'Dojah' : 'Sumsub';
    setConfirmModalConfig({
      isOpen: true,
      title: `Switch Identity Provider to ${label}`,
      description: `Run all new KYC verifications (BVN & NIN) through ${label}? Existing verified users are not affected.`,
      variant: 'primary',
      onConfirm: async () => {
        setIdentitySaving(true);
        setConfirmLoading(true);
        setPageError(null);
        setNotice(null);
        try {
          const res = await updateIdentityProviderConfig(target);
          applyIdentityConfig(res);
          setNotice(
            res.warning
              ? `Identity provider set to ${target} — warning: ${res.warning}`
              : `Identity verification provider switched to ${label}.`
          );
          setTimeout(() => setNotice(null), 6000);
        } catch (err: unknown) {
          setPageError(
            'Failed to switch identity provider: ' +
              (err instanceof Error ? err.message : String(err))
          );
        } finally {
          setIdentitySaving(false);
          setConfirmLoading(false);
          setConfirmModalConfig((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const requestSaveCompliance = () => {
    const parsedTier1 = parseInt(tier1Limit || '0', 10);
    const parsedTier2 = parseInt(dailyLimit || '0', 10);
    if (!Number.isFinite(parsedTier1) || parsedTier1 <= 0 || !Number.isFinite(parsedTier2) || parsedTier2 <= 0) {
      setPageError('Both Tier 1 and Tier 2 daily limits must be positive NGN values.');
      return;
    }
    setConfirmModalConfig({
      isOpen: true,
      title: 'Update CBN Compliance Daily Limits',
      description: `Set Tier 1 daily limit to ${formatNGN(parsedTier1)} and Tier 2 daily limit to ${formatNGN(parsedTier2)}?`,
      variant: 'primary',
      onConfirm: async () => {
        setConfirmLoading(true);
        setPageError(null);
        setNotice(null);
        try {
          await updateComplianceLimits(parsedTier2, parsedTier1);
          setSavedTier1Limit(String(parsedTier1));
          setSavedDailyLimit(String(parsedTier2));
          setNotice(
            `Compliance daily limits saved (Tier 1: ${formatNGN(parsedTier1)} · Tier 2: ${formatNGN(parsedTier2)}) and audit-logged.`
          );
          setTimeout(() => setNotice(null), 5000);
        } catch (err: unknown) {
          setPageError(
            'Failed to save compliance limits: ' +
              (err instanceof Error ? err.message : String(err))
          );
        } finally {
          setConfirmLoading(false);
          setConfirmModalConfig((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  const requestToggleFailover = () => {
    const nextState = !autoFailover;
    setConfirmModalConfig({
      isOpen: true,
      title: `${nextState ? 'Enable' : 'Disable'} Automatic Provider Failover`,
      description: nextState
        ? 'Payouts will automatically fail over to fallback rails if the primary provider degrades.'
        : 'Failover will be disabled; failed transactions will require manual operator action.',
      variant: nextState ? 'primary' : 'warning',
      onConfirm: async () => {
        setConfirmLoading(true);
        setPageError(null);
        setNotice(null);
        try {
          await updateFailoverConfig(nextState, settings?.failoverOrder);
          setAutoFailover(nextState);
          setNotice(`Automatic failover ${nextState ? 'ENABLED' : 'DISABLED'} and audit-logged.`);
          setTimeout(() => setNotice(null), 5000);
        } catch (err: unknown) {
          setPageError(
            'Failed to update failover setting: ' +
              (err instanceof Error ? err.message : String(err))
          );
        } finally {
          setConfirmLoading(false);
          setConfirmModalConfig((prev) => ({ ...prev, isOpen: false }));
        }
      },
    });
  };

  if (loading || !settings) {
    return (
      <div className="space-y-6 pb-12" aria-busy="true" aria-label="Loading settings">
        <div className="space-y-2">
          <Skeleton className="h-6 w-44" />
          <Skeleton className="h-3.5 w-80 max-w-[75vw]" />
        </div>
        <div className="flex gap-2 border-b border-border pb-2.5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-7 w-28 rounded-md" />
          ))}
        </div>
        <TableSkeleton rows={4} />
      </div>
    );
  }

  const solanaTreasury =
    settings.treasuryAddresses?.solana ||
    treasury?.chains.find((c) => c.chain.toLowerCase().includes('solana'))?.treasuryAddress ||
    process.env.NEXT_PUBLIC_KUDI_TREASURY_SOLANA_ADDRESS ||
    null;
  const monadTreasury =
    settings.treasuryAddresses?.monad ||
    treasury?.chains.find((c) => c.chain.toLowerCase().includes('monad'))?.treasuryAddress ||
    process.env.NEXT_PUBLIC_KUDI_TREASURY_EVM_ADDRESS ||
    null;
  const stellarTreasury =
    settings.treasuryAddresses?.stellar ||
    treasury?.chains.find((c) => c.chain.toLowerCase().includes('stellar'))?.treasuryAddress ||
    process.env.NEXT_PUBLIC_KUDI_TREASURY_STELLAR_ADDRESS ||
    null;

  const primaryRail = rails.find((r) => r.active) || rails[0] || null;
  const standbyRails = rails.filter((r) => !primaryRail || r.id !== primaryRail.id);

  const infraNodes = [
    { key: 'fastifyApi', label: 'Fastify REST API', status: settings.health.fastifyApi, Icon: Server },
    { key: 'postgresPrisma', label: 'PostgreSQL Prisma', status: settings.health.postgresPrisma, Icon: Database },
    { key: 'redisBullmq', label: 'Redis & BullMQ', status: settings.health.redisBullmq, Icon: Activity },
    { key: 'monadMetropolisRpc', label: 'Monad Testnet RPC', status: settings.health.monadMetropolisRpc, Icon: Server },
    { key: 'solanaRpc', label: 'Solana RPC', status: settings.health.solanaRpc, Icon: Server },
  ] as const;

  const anyInfraDown = infraNodes.some((n) => n.status === 'DOWN');
  const anyInfraDegraded = infraNodes.some((n) => n.status === 'DEGRADED');
  const infraOverallBadge = anyInfraDown
    ? { label: 'Service Outage Detected', variant: 'destructive' as const, live: false }
    : anyInfraDegraded
      ? { label: 'Degraded Performance', variant: 'warning' as const, live: false }
      : { label: 'All Systems Operational', variant: 'success' as const, live: true };

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="Settings & Audit"
        badge={
          hasUnsavedChanges ? (
            <Badge variant="warning" dot>
              Unsaved changes
            </Badge>
          ) : null
        }
        subtitle="Maintenance controls, treasury vaults & sweeps, KYC compliance, node telemetry, and audit logs."
      />

      {maintenanceEnabled && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-red-700 dark:text-destructive flex items-start gap-3 animate-fade-in">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="space-y-0.5 min-w-0">
            <p className="font-bold">Platform Maintenance Mode is ACTIVE</p>
            <p className="text-muted-foreground">
              Mobile apps are displaying the System Upgrade modal blocking deposits and payouts.
              {maintenanceUpdatedAt && (
                <span className="ml-1 font-mono">
                  (Updated <RelativeTime value={maintenanceUpdatedAt} showAbsolute />)
                </span>
              )}
            </p>
          </div>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center justify-between gap-2 animate-fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="break-words">{notice}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
            className="p-0.5 rounded hover:bg-secondary cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {pageError && (
        <div className="rounded-xl border border-destructive/35 bg-destructive/10 px-4 py-2.5 text-xs text-red-700 dark:text-destructive font-medium flex items-center justify-between gap-2 animate-fade-in">
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="break-words">{pageError}</span>
          </div>
          <button
            type="button"
            onClick={() => setPageError(null)}
            aria-label="Dismiss error"
            className="p-0.5 rounded hover:bg-secondary cursor-pointer shrink-0"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Sticky Sub-Tab Bar with Animated Underline Indicator */}
      <div className="sticky top-0 z-20 -mx-4 px-4 md:-mx-10 md:px-10 bg-background/95 border-b border-border">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {SETTINGS_TABS.map(({ id, label, Icon }) => {
            const selected = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setActiveTab(id)}
                className={`relative inline-flex items-center gap-1.5 px-3 py-3 font-mono text-xs whitespace-nowrap transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  selected ? 'text-foreground font-bold' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
                {selected && (
                  <motion.span
                    layoutId="settings-tab-underline"
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { duration: MOTION_DURATION.base, ease: MOTION_EASE.standard }
                    }
                    className="absolute inset-x-0 -bottom-px h-0.5 bg-foreground"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ─── TAB 1: GENERAL & MAINTENANCE ─── */}
      {activeTab === 'general' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card
            title="Platform Maintenance Mode"
            subtitle="Safeguard operations during system upgrades and contract deployments"
            headerAction={
              <Badge
                variant={maintenanceEnabled ? 'destructive' : 'success'}
                live={!maintenanceEnabled}
                dot={maintenanceEnabled}
              >
                {maintenanceEnabled ? 'ACTIVE (BLOCKING)' : 'LIVE'}
              </Badge>
            }
          >
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border">
                <p className="text-xs text-muted-foreground leading-relaxed">
                  {maintenanceEnabled
                    ? 'Customer wallet apps are currently locked behind the upgrade screen.'
                    : 'All customer deposit, spend, and auth systems are operational.'}
                </p>
                <Button
                  size="sm"
                  variant={maintenanceEnabled ? 'primary' : 'destructive'}
                  onClick={() => setMaintenanceConfirmModal(true)}
                  className="shrink-0 self-start sm:self-center"
                >
                  {maintenanceEnabled ? <Power className="h-3.5 w-3.5" /> : <PowerOff className="h-3.5 w-3.5" />}
                  <span>{maintenanceEnabled ? 'Disable Maintenance' : 'Enable Maintenance'}</span>
                </Button>
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="maint-msg"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                  >
                    Mobile Upgrade Message
                  </label>
                  <textarea
                    id="maint-msg"
                    rows={3}
                    value={maintenanceMessage}
                    onChange={(e) => setMaintenanceMessage(e.target.value)}
                    className="w-full rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="maint-duration"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                  >
                    Estimated Duration (Minutes)
                  </label>
                  <Input
                    id="maint-duration"
                    type="number"
                    mono
                    value={maintenanceDuration}
                    onChange={(e) =>
                      setMaintenanceDuration(
                        e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10))
                      )
                    }
                    placeholder="30"
                  />
                </div>

                <Button
                  variant="secondary"
                  size="sm"
                  disabled={maintenanceSaving}
                  onClick={() => {
                    setConfirmModalConfig({
                      isOpen: true,
                      title: 'Update Maintenance Parameters',
                      description:
                        'Persist the maintenance message and estimated duration to the backend and broadcast to mobile screens?',
                      variant: 'primary',
                      onConfirm: async () => {
                        setMaintenanceSaving(true);
                        setConfirmLoading(true);
                        setPageError(null);
                        setNotice(null);
                        try {
                          const res = await updateMaintenanceConfig({
                            enabled: maintenanceEnabled,
                            message: maintenanceMessage,
                            estimatedMinutes:
                              maintenanceDuration === '' ? null : Number(maintenanceDuration),
                          });
                          setSavedMaintenanceMessage(res.message ?? maintenanceMessage);
                          setSavedMaintenanceDuration(
                            typeof res.estimatedMinutes === 'number'
                              ? res.estimatedMinutes
                              : maintenanceDuration
                          );
                          setMaintenanceUpdatedAt(res.updatedAt || new Date().toISOString());
                          setNotice('Maintenance parameters saved and broadcast to mobile nodes.');
                          setTimeout(() => setNotice(null), 4000);
                        } catch (err: unknown) {
                          setPageError(
                            'Failed to save maintenance parameters: ' +
                              (err instanceof Error ? err.message : String(err))
                          );
                        } finally {
                          setMaintenanceSaving(false);
                          setConfirmLoading(false);
                          setConfirmModalConfig((prev) => ({ ...prev, isOpen: false }));
                        }
                      },
                    });
                  }}
                >
                  Update Maintenance Details
                </Button>
              </div>
            </div>
          </Card>

          <Card
            title="Payment Rails & Automatic Failover"
            subtitle="High-availability liquidity routing when primary payout rails degrade"
            headerAction={
              <Badge variant={autoFailover ? 'success' : 'warning'} live={autoFailover} dot={!autoFailover}>
                {autoFailover ? 'Failover Armed' : 'Manual Only'}
              </Badge>
            }
          >
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-border">
                <div className="min-w-0">
                  <span className="text-xs font-bold text-foreground block">
                    Automatic Provider Failover
                  </span>
                  <span className="text-[11.5px] text-muted-foreground mt-0.5 block">
                    Automatically route NGN payouts to standby rails if the primary provider degrades or returns 5xx.
                  </span>
                </div>
                <ToggleSwitch
                  size="md"
                  checked={autoFailover}
                  onChange={requestToggleFailover}
                  label="Toggle automatic provider failover"
                />
              </div>

              <div className="text-[11.5px] font-mono text-muted-foreground space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span>Primary Rail</span>
                  <span className="font-bold text-foreground truncate">
                    {primaryRail ? primaryRail.name : 'Not configured'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span>Hot Standby</span>
                  <span className="font-bold text-foreground truncate">
                    {standbyRails.length > 0
                      ? standbyRails.map((r) => r.name).join(' → ')
                      : 'None'}
                  </span>
                </div>
                {settings.failoverOrder && settings.failoverOrder.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span>Failover Order</span>
                    <span className="font-bold text-foreground truncate">
                      {settings.failoverOrder.map((id) => id.toUpperCase()).join(' → ')}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span>Rate Spread Tolerance</span>
                  <span className="font-bold text-foreground tabular-nums">
                    {settings.rateSpreadToleranceBps} bps
                  </span>
                </div>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ─── TAB 2: TREASURY & SWEEPS ─── */}
      {activeTab === 'treasury' && (
        <div className="space-y-6">
          {/* Central Treasury Vault Addresses (Solana, Monad EVM, Stellar) */}
          <Card
            noPadding
            className="overflow-hidden"
            title="Central Treasury Vault Addresses"
            subtitle="On-chain destinations for customer deposit sweeps and liquidity backing"
          >
            <div className="grid md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-border">
              {(
                [
                  {
                    chainKey: 'solana',
                    title: 'Solana Central Treasury',
                    badge: 'Solana SPL',
                    address: solanaTreasury,
                    accentClass: 'text-emerald-700 dark:text-emerald-400',
                    emptyText: 'KUDI_TREASURY_SOLANA_ADDRESS not configured.',
                  },
                  {
                    chainKey: 'monad',
                    title: 'Monad EVM Treasury',
                    badge: 'Monad Testnet',
                    address: monadTreasury,
                    accentClass: 'text-foreground',
                    emptyText: 'KUDI_TREASURY_EVM_ADDRESS not configured.',
                  },
                  {
                    chainKey: 'stellar',
                    title: 'Stellar Treasury Vault',
                    badge: 'Stellar XLM/USDC',
                    address: stellarTreasury,
                    accentClass: 'text-foreground',
                    emptyText: 'KUDI_TREASURY_STELLAR_ADDRESS not configured.',
                  },
                ]
              ).map((vault) => {
                const explorerHref = vault.address
                  ? getExplorerAddressUrl(vault.chainKey, vault.address, chains)
                  : null;
                return (
                  <div key={vault.chainKey} className="p-5 space-y-2.5 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-bold text-xs text-foreground truncate">
                        <Building2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="truncate">{vault.title}</span>
                      </span>
                      <Badge variant="silver">{vault.badge}</Badge>
                    </div>
                    {vault.address ? (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-background px-3 py-2">
                        <span
                          className={`font-mono text-[11px] truncate ${vault.accentClass}`}
                          title={vault.address}
                        >
                          {vault.address}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <CopyButton value={vault.address} label={`Copy ${vault.title}`} />
                          {explorerHref && (
                            <a
                              href={explorerHref}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open ${vault.title} on explorer`}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs text-amber-700 dark:text-amber-400">{vault.emptyText}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          {/* Treasury & Gas Runway */}
          <Card
            noPadding
            className="overflow-hidden"
            title="Treasury & Gas Runway"
            subtitle="Native gas + stablecoin float per chain and remaining drip runway"
          >
            {!treasury || treasury.chains.length === 0 ? (
              <EmptyState compact icon={Coins} title="Treasury snapshot unavailable" hint="Check RPC connectivity and treasury env configuration." />
            ) : (
              <div>
                {treasury.chains.some((c) => c.lowRunway) && (
                  <div className="border-b border-amber-600/30 bg-amber-500/10 px-5 py-2.5 text-xs text-amber-800 dark:text-amber-400 font-medium flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>
                      Low gas runway on{' '}
                      {treasury.chains
                        .filter((c) => c.lowRunway)
                        .map((c) => `${c.nativeSymbol} (${c.chain})`)
                        .join(', ')}
                      . Fund treasury before sweeps fail.
                    </span>
                  </div>
                )}
                <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-border">
                  {treasury.chains.map((c) => (
                    <div key={c.chain} className="p-5 space-y-3 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-bold text-xs text-foreground capitalize">
                          {c.chain} Treasury
                        </span>
                        <Badge dot variant={c.lowRunway ? 'warning' : 'success'}>
                          {c.lowRunway ? 'LOW RUNWAY' : 'HEALTHY'}
                        </Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-4 pt-1 text-xs font-mono">
                        <div>
                          <span className="text-[10px] uppercase text-muted-foreground block">
                            Native {c.nativeSymbol}
                          </span>
                          <span className="text-[15px] font-bold text-foreground tabular-nums">
                            {c.nativeBalance !== null ? `${c.nativeBalance.toFixed(4)} ${c.nativeSymbol}` : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase text-muted-foreground block">
                            {c.floatToken} Float
                          </span>
                          <span className="text-[15px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {c.floatBalance !== null ? formatUSDC(c.floatBalance, { suffix: c.floatToken }) : '—'}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase text-muted-foreground block">
                            Drip Policy
                          </span>
                          <span className="text-foreground tabular-nums">
                            {c.dripAmount} {c.nativeSymbol} / drip
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] uppercase text-muted-foreground block">
                            Runway
                          </span>
                          <span className="font-bold text-foreground tabular-nums">
                            {c.dripsRemaining !== null ? `${c.dripsRemaining.toLocaleString()} drips` : '—'}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>

          {/* Sweep Health + Sweep Gas Policy */}
          <div className="grid gap-5 lg:grid-cols-2">
            <Card
              title="Sweep Health Summary"
              subtitle="Server-computed sweep pipeline across tracked deposits"
            >
              {!sweepHealth ? (
                <EmptyState compact icon={Activity} title="Sweep health unavailable" hint="Check API connectivity." />
              ) : (
                <div className="space-y-4">
                  <SegmentedDistributionBar
                    ariaLabel="Sweep health pipeline breakdown"
                    segments={[
                      {
                        key: 'swept',
                        label: 'Swept',
                        value: sweepHealth.summary.sweptUSDC,
                        displayValue: formatUSDC(sweepHealth.summary.sweptUSDC, { decimals: 0 }),
                        tone: 'success',
                      },
                      {
                        key: 'pending',
                        label: 'Pending',
                        value: sweepHealth.summary.pendingUSDC,
                        displayValue: formatUSDC(sweepHealth.summary.pendingUSDC),
                        tone: 'muted',
                      },
                      {
                        key: 'processing',
                        label: 'Processing',
                        value: sweepHealth.summary.processingUSDC,
                        displayValue: formatUSDC(sweepHealth.summary.processingUSDC),
                        tone: 'primary',
                      },
                      {
                        key: 'failed',
                        label: 'Failed',
                        value: sweepHealth.summary.failedUSDC,
                        displayValue: formatUSDC(sweepHealth.summary.failedUSDC),
                        tone: 'destructive',
                      },
                    ]}
                  />
                  <div className="flex flex-wrap gap-2 pt-2 border-t border-border">
                    <Badge variant="silver">{sweepHealth.summary.totalDeposits} deposits tracked</Badge>
                    <Badge dot variant={sweepHealth.summary.exhaustedCount > 0 ? 'warning' : 'success'}>
                      {sweepHealth.summary.exhaustedCount} exhausted
                    </Badge>
                    <Badge variant="outline">
                      Float exposure: {formatUSDC(sweepHealth.summary.floatExposureUSDC)}
                    </Badge>
                  </div>
                </div>
              )}
            </Card>

            <Card
              title="Crypto Sweep & Gas Policy"
              subtitle="Configure sweep mode with backend-resolved gas payment"
            >
              <div className="space-y-4">
                {storedSweepModeRaw &&
                  storedSweepModeRaw !== 'AUTO' &&
                  storedSweepModeRaw !== 'SPONSORED' && (
                    <div className="rounded-lg border border-amber-600/30 bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-400">
                      Stored sweep mode <strong>{storedSweepModeRaw}</strong> is deprecated. Save a new policy below.
                    </div>
                  )}

                <div className="grid grid-cols-2 gap-2.5">
                  {(
                    [
                      {
                        id: 'AUTO' as const,
                        title: 'Auto Fallback',
                        desc: 'Privy gas sponsor first, falls back to treasury drip.',
                      },
                      {
                        id: 'SPONSORED' as const,
                        title: 'Privy Relayer',
                        desc: 'Requires Privy Gas Sponsorship policies enabled.',
                      },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setSweepMode(opt.id)}
                      className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                        sweepMode === opt.id
                          ? 'border-emerald-600/50 bg-emerald-500/10 text-foreground'
                          : 'border-border bg-muted/20 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-xs font-bold text-foreground">{opt.title}</span>
                        {sweepMode === opt.id && <Zap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />}
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{opt.desc}</p>
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <span className="text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground block">
                    Gas Payment Mode
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'TREASURY_FEE_PAYER' as const, label: 'Treasury Fee-Payer' },
                        { id: 'PRIVY_SPONSOR' as const, label: 'Privy Sponsor' },
                      ]
                    ).map((gOpt) => (
                      <button
                        key={gOpt.id}
                        type="button"
                        onClick={() => setGasPaymentMode(gOpt.id)}
                        className={`rounded-md border px-3 py-2 font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                          gasPaymentMode === gOpt.id
                            ? 'border-emerald-600/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-400'
                            : 'border-border bg-muted/20 text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {gOpt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-border text-[11px] font-mono text-muted-foreground">
                  <span>
                    Effective Gas: <strong className="text-foreground">{effectiveMode || gasPaymentMode}</strong>
                  </span>
                  <Button
                    size="sm"
                    variant="primary"
                    loading={sweepSaving}
                    onClick={requestSweepConfigSave}
                  >
                    Save Sweep Policy
                  </Button>
                </div>

                {sweepReceipt && (
                  <div className="rounded-lg border border-emerald-600/30 bg-emerald-500/10 p-3 text-[11px] font-mono space-y-0.5">
                    <p className="font-bold text-emerald-800 dark:text-emerald-400">
                      Policy Receipt {sweepAuditId ? `· ${sweepAuditId.slice(0, 8)}` : ''}
                    </p>
                    <p className="text-muted-foreground">
                      {sweepReceipt.previous.mode} → {sweepReceipt.new.mode} by {sweepReceipt.changedBy}
                    </p>
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Treasury Drip Ledger (FIXED column collision between AMOUNT and TX!) */}
          <Card
            noPadding
            className="overflow-hidden"
            title="Treasury Drip Ledger"
            subtitle="Native gas drips paid by the treasury to unblock sweeps (24h totals)"
            headerAction={
              dripLedger ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant="silver">{dripLedger.totals.last24h.count} drips</Badge>
                  <Badge variant="success">{dripLedger.totals.last24h.confirmed} ok</Badge>
                  {dripLedger.totals.last24h.failed > 0 && (
                    <Badge variant="warning">{dripLedger.totals.last24h.failed} failed</Badge>
                  )}
                </div>
              ) : null
            }
          >
            {!dripLedger || dripLedger.drips.length === 0 ? (
              <EmptyState compact icon={Coins} title="No drips recorded" hint="Native gas drips for sweep preflight will appear here." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2.5">Time</th>
                      <th className="px-3 py-2.5">Chain</th>
                      <th className="px-3 py-2.5">Wallet</th>
                      <th className="px-4 py-2.5 text-right whitespace-nowrap">Amount</th>
                      <th className="px-4 py-2.5 whitespace-nowrap">Tx Hash</th>
                      <th className="px-3 py-2.5">Trigger</th>
                      <th className="px-5 py-2.5 text-right">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {dripLedger.drips.slice(0, 50).map((drip) => (
                      <tr
                        key={drip.id}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                      >
                        <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <RelativeTime value={drip.time} showAbsolute />
                        </td>
                        <td className="px-3 py-3 font-bold text-foreground capitalize whitespace-nowrap">
                          {drip.chain}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap" title={drip.walletAddress}>
                          {truncateHash(drip.walletAddress, 6, 4)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-foreground whitespace-nowrap tabular-nums">
                          {drip.amountNative.toFixed(4)} {getChainNativeSymbol(drip.chain)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {(() => {
                            const href = getExplorerTxUrl(drip.chain, drip.txHash, chains);
                            return href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className="font-mono text-[11px] text-foreground hover:text-emerald-700 dark:hover:text-emerald-400 inline-flex items-center gap-1"
                              >
                                <span>{truncateHash(drip.txHash, 8, 6)}</span>
                                <ExternalLink className="h-3 w-3 text-muted-foreground" />
                              </a>
                            ) : (
                              <span className="font-mono text-[11px] text-muted-foreground">
                                {truncateHash(drip.txHash, 8, 6)}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          {drip.trigger}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <Badge
                              dot
                              variant={
                                drip.status === 'CONFIRMED'
                                  ? 'success'
                                  : drip.status === 'FAILED' || drip.status === 'TIMEOUT'
                                    ? 'warning'
                                    : 'silver'
                              }
                            >
                              {drip.status}
                            </Badge>
                            {drip.cause && <Badge variant="outline">{drip.cause}</Badge>}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ─── TAB 1b: WITHDRAWAL FEES ─── */}
      {activeTab === 'fees' && (
        <div className="space-y-5">
          {feeBanner && (
            <div
              className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 ${
                feeBanner.tone === 'success'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                  : 'border-destructive/30 bg-destructive/10 text-red-700 dark:text-destructive'
              }`}
            >
              <span>{feeBanner.message}</span>
              <button
                type="button"
                onClick={() => setFeeBanner(null)}
                className="text-xs underline cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          <div className="grid gap-5 lg:grid-cols-2">
            {/* Fiat (NGN) Withdrawal Fee */}
            <Card
              title="Fiat (NGN) Withdrawal Fee"
              subtitle="Applied to NGN bank payouts and off-ramp cashouts. Broadcast live to the Wallet app."
            >
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Flat Fee (₦ NGN)
                    </label>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      mono
                      value={fiatFlatNGN}
                      onChange={(e) => setFiatFlatNGN(e.target.value)}
                      placeholder="20"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Percentage Fee (%)
                    </label>
                    <Input
                      type="number"
                      step="0.05"
                      min="0"
                      max="25"
                      mono
                      value={fiatPercent}
                      onChange={(e) => setFiatPercent(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Min Fee (₦ NGN)
                    </label>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      mono
                      value={fiatMinNGN}
                      onChange={(e) => setFiatMinNGN(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Max Cap (₦, optional)
                    </label>
                    <Input
                      type="number"
                      step="1"
                      min="0"
                      mono
                      value={fiatMaxNGN}
                      onChange={(e) => setFiatMaxNGN(e.target.value)}
                      placeholder="No cap"
                    />
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs font-mono flex items-center justify-between">
                  <span className="text-muted-foreground">Preview on ₦50,000 payout:</span>
                  <span className="font-bold text-foreground">
                    ₦
                    {(() => {
                      const flat = Number(fiatFlatNGN) || 0;
                      const pct = Number(fiatPercent) || 0;
                      const min = Number(fiatMinNGN) || 0;
                      const max = fiatMaxNGN.trim() !== '' ? Number(fiatMaxNGN) : null;
                      let fee = flat + 50000 * (pct / 100);
                      if (min > 0) fee = Math.max(fee, min);
                      if (max !== null && Number.isFinite(max)) fee = Math.min(fee, max);
                      return fee.toLocaleString('en-NG', { maximumFractionDigits: 2 });
                    })()}
                  </span>
                </div>
              </div>
            </Card>

            {/* Crypto Withdrawal Fee */}
            <Card
              title="Crypto Withdrawal Fee"
              subtitle="Applied to on-chain sends (Solana, Monad/EVM, Stellar). Supports optional per-chain flat overrides."
            >
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Default Flat Fee (USDC)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      mono
                      value={cryptoFlatUSDC}
                      onChange={(e) => setCryptoFlatUSDC(e.target.value)}
                      placeholder="0.01"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Percentage Fee (%)
                    </label>
                    <Input
                      type="number"
                      step="0.05"
                      min="0"
                      max="25"
                      mono
                      value={cryptoPercent}
                      onChange={(e) => setCryptoPercent(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Min Fee (USDC)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      mono
                      value={cryptoMinUSDC}
                      onChange={(e) => setCryptoMinUSDC(e.target.value)}
                      placeholder="0"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block">
                      Max Cap (USDC, optional)
                    </label>
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      mono
                      value={cryptoMaxUSDC}
                      onChange={(e) => setCryptoMaxUSDC(e.target.value)}
                      placeholder="No cap"
                    />
                  </div>
                </div>

                <div className="pt-2 border-t border-border/60 space-y-2">
                  <span className="text-[10.5px] font-mono uppercase tracking-wider text-muted-foreground block">
                    Per-Chain Flat Override (USDC — leave blank to use default)
                  </span>
                  <div className="grid grid-cols-3 gap-2.5">
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-mono text-muted-foreground">Solana</label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        mono
                        value={solanaFlatOverride}
                        onChange={(e) => setSolanaFlatOverride(e.target.value)}
                        placeholder={cryptoFlatUSDC || '0.01'}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-mono text-muted-foreground">Monad</label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        mono
                        value={monadFlatOverride}
                        onChange={(e) => setMonadFlatOverride(e.target.value)}
                        placeholder={cryptoFlatUSDC || '0.01'}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[10.5px] font-mono text-muted-foreground">Stellar</label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        mono
                        value={stellarFlatOverride}
                        onChange={(e) => setStellarFlatOverride(e.target.value)}
                        placeholder={cryptoFlatUSDC || '0.01'}
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs font-mono flex items-center justify-between">
                  <span className="text-muted-foreground">Preview on $100 crypto send:</span>
                  <span className="font-bold text-foreground">
                    $
                    {(() => {
                      const flat = Number(cryptoFlatUSDC) || 0;
                      const pct = Number(cryptoPercent) || 0;
                      const min = Number(cryptoMinUSDC) || 0;
                      const max = cryptoMaxUSDC.trim() !== '' ? Number(cryptoMaxUSDC) : null;
                      let fee = flat + 100 * (pct / 100);
                      if (min > 0) fee = Math.max(fee, min);
                      if (max !== null && Number.isFinite(max)) fee = Math.min(fee, max);
                      return fee.toFixed(4).replace(/\.?0+$/, '');
                    })()}{' '}
                    USDC
                  </span>
                </div>
              </div>
            </Card>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-5 py-3.5">
            <div className="text-xs text-muted-foreground font-mono">
              {feeUpdatedAt
                ? `Last updated: ${new Date(feeUpdatedAt).toLocaleString()}`
                : 'Using default fee schedule (₦20 fiat · $0.01 crypto)'}
            </div>
            <Button
              variant="primary"
              size="sm"
              loading={feeSaving}
              onClick={async () => {
                setFeeSaving(true);
                setFeeBanner(null);
                try {
                  const chainOverrides: Record<string, { flatUSDC?: number }> = {};
                  if (solanaFlatOverride.trim() !== '') chainOverrides.solana = { flatUSDC: Number(solanaFlatOverride) };
                  if (monadFlatOverride.trim() !== '') chainOverrides.monad = { flatUSDC: Number(monadFlatOverride) };
                  if (stellarFlatOverride.trim() !== '') chainOverrides.stellar = { flatUSDC: Number(stellarFlatOverride) };

                  const saved: AdminFeeConfig = await updateFeeConfig({
                    fiatWithdrawal: {
                      flatNGN: Number(fiatFlatNGN) || 0,
                      percent: Number(fiatPercent) || 0,
                      minNGN: Number(fiatMinNGN) || 0,
                      maxNGN: fiatMaxNGN.trim() !== '' ? Number(fiatMaxNGN) : null,
                    },
                    cryptoWithdrawal: {
                      flatUSDC: Number(cryptoFlatUSDC) || 0,
                      percent: Number(cryptoPercent) || 0,
                      minUSDC: Number(cryptoMinUSDC) || 0,
                      maxUSDC: cryptoMaxUSDC.trim() !== '' ? Number(cryptoMaxUSDC) : null,
                      chainOverrides,
                    },
                  });
                  if (saved.updatedAt) setFeeUpdatedAt(saved.updatedAt);
                  setFeeBanner({
                    tone: 'success',
                    message: 'Withdrawal fee schedule saved & broadcast live to all connected apps.',
                  });
                } catch (err) {
                  setFeeBanner({
                    tone: 'error',
                    message: err instanceof Error ? err.message : 'Failed to save withdrawal fees.',
                  });
                } finally {
                  setFeeSaving(false);
                }
              }}
            >
              Save Fee Schedule
            </Button>
          </div>
        </div>
      )}

      {/* ─── TAB 3: COMPLIANCE & KYC ─── */}
      {activeTab === 'compliance' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card
            title="CBN Compliance Limits & Bounds"
            subtitle="Daily NGN payout limits enforced by customer KYC tier"
          >
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="tier1-limit"
                  className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                >
                  Tier 1 Max Daily Limit (NGN)
                </label>
                <Input
                  id="tier1-limit"
                  type="number"
                  mono
                  value={tier1Limit}
                  onChange={(e) => setTier1Limit(e.target.value)}
                />
                <p className="text-[11px] font-mono text-muted-foreground tabular-nums">
                  Formatted: {formatNGN(parseInt(tier1Limit || '0', 10))} / day
                </p>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="tier2-limit"
                  className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                >
                  Tier 2 Max Daily Limit (NGN)
                </label>
                <Input
                  id="tier2-limit"
                  type="number"
                  mono
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(e.target.value)}
                />
                <p className="text-[11px] font-mono text-muted-foreground tabular-nums">
                  Formatted: {formatNGN(parseInt(dailyLimit || '0', 10))} / day
                </p>
              </div>
              <Button variant="primary" size="sm" onClick={requestSaveCompliance}>
                Save Compliance Parameters
              </Button>
            </div>
          </Card>

          <Card
            noPadding
            className="overflow-hidden"
            title="Identity Verification Provider"
            subtitle="Active KYC provider used for BVN & NIN verification"
            headerAction={
              <Badge
                dot
                live={Boolean(identityProvider)}
                variant={identityProvider ? 'success' : 'destructive'}
              >
                {identityProvider ?? 'NONE'}
              </Badge>
            }
          >
            <div className="divide-y divide-border">
              {(
                [
                  {
                    id: 'DOJAH' as const,
                    label: 'Dojah',
                    desc: 'Instant BVN / NIN lookup with name & DOB match',
                  },
                  {
                    id: 'SUMSUB' as const,
                    label: 'Sumsub',
                    desc: 'Non-Doc (E-KYC) BVN / NIN database verification',
                  },
                ]
              ).map((opt) => {
                const isActive = identityProvider === opt.id;
                const isConfigured = Boolean(identityConfigured[opt.id]);
                return (
                  <div
                    key={opt.id}
                    className="px-5 py-4 flex items-center justify-between gap-3 hover:bg-muted/25 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-bold text-foreground">{opt.label}</span>
                        <Badge variant={isConfigured ? 'success' : 'secondary'}>
                          {isConfigured ? 'KEYS SET' : 'NO KEYS'}
                        </Badge>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-0.5">{opt.desc}</p>
                    </div>
                    <Button
                      size="sm"
                      variant={isActive ? 'secondary' : 'outline'}
                      disabled={isActive || identitySaving}
                      onClick={() => requestIdentityProviderSwitch(opt.id)}
                      className="shrink-0"
                    >
                      {isActive ? 'Active' : `Switch to ${opt.label}`}
                    </Button>
                  </div>
                );
              })}
            </div>
            {(identityUpdatedAt || identityWarning) && (
              <div className="border-t border-border px-5 py-3 text-[11px] font-mono text-muted-foreground">
                {identityWarning ? (
                  <span className="text-amber-800 dark:text-amber-400">{identityWarning}</span>
                ) : (
                  <span>
                    Source: {identitySource} · Updated{' '}
                    <RelativeTime value={identityUpdatedAt} showAbsolute />
                  </span>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ─── TAB 4: INFRASTRUCTURE TELEMETRY ─── */}
      {activeTab === 'infra' && (
        <Card
          noPadding
          className="overflow-hidden"
          title="Infrastructure Health & Node Telemetry"
          subtitle="Live health probe status for APIs, databases, queues, and RPC nodes"
          headerAction={
            <Badge
              variant={infraOverallBadge.variant}
              live={infraOverallBadge.live}
              dot={!infraOverallBadge.live}
            >
              {infraOverallBadge.label}
            </Badge>
          }
        >
          <div className="divide-y divide-border">
            {infraNodes.map(({ key, label, status, Icon }) => {
              const isHealthy = status === 'HEALTHY';
              const isDegraded = status === 'DEGRADED';
              return (
                <div
                  key={key}
                  className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 hover:bg-muted/25 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border bg-muted/50 text-foreground">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-foreground">{label}</span>
                        <LiveDot tone={isHealthy ? 'success' : isDegraded ? 'warning' : 'destructive'} />
                      </div>
                      <span className="font-mono text-[10.5px] text-muted-foreground">
                        {isHealthy
                          ? 'Probe healthy'
                          : isDegraded
                            ? 'Elevated errors or latency'
                            : 'Unreachable / probe failing'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <Badge
                      dot
                      variant={isHealthy ? 'success' : isDegraded ? 'warning' : 'destructive'}
                    >
                      {status}
                    </Badge>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* ─── TAB 5: AUDIT LOG (Searchable & Filterable) ─── */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="relative flex-1 max-w-md min-w-0">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search operator email, action, or details..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                className="pl-9 h-9 text-xs"
              />
            </div>

            <div
              role="group"
              aria-label="Filter audit logs by action type"
              className="inline-flex flex-wrap items-center rounded-lg border border-border bg-muted/50 p-0.5 self-start sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setAuditActionFilter('ALL')}
                className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                  auditActionFilter === 'ALL'
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                ALL
              </button>
              {auditActions.map((act) => (
                <button
                  key={act}
                  type="button"
                  onClick={() => setAuditActionFilter(act)}
                  className={`rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition-colors cursor-pointer ${
                    auditActionFilter === act
                      ? 'bg-card text-foreground shadow-xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {act}
                </button>
              ))}
            </div>
          </div>

          <Card
            noPadding
            className="overflow-hidden"
            title="Administrative Action Audit Log"
            subtitle="Cryptographically logged audit history for regulatory SEC & CBN reporting"
          >
            {filteredAuditLogs.length === 0 ? (
              <EmptyState
                icon={FileText}
                title="No audit events found"
                description="No administrative audit records matched your search or action filter."
                action={
                  auditSearch || auditActionFilter !== 'ALL' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setAuditSearch('');
                        setAuditActionFilter('ALL');
                      }}
                    >
                      Reset filters
                    </Button>
                  ) : null
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-[12px]">
                  <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                    <tr>
                      <th className="px-5 py-2.5">Timestamp</th>
                      <th className="px-3 py-2.5">Operator Email</th>
                      <th className="px-3 py-2.5">Action Type</th>
                      <th className="px-5 py-2.5">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredAuditLogs.map((log) => (
                      <tr
                        key={log.id}
                        className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                      >
                        <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                          <RelativeTime value={log.timestamp} showAbsolute />
                        </td>
                        <td className="px-3 py-3 font-bold text-foreground whitespace-nowrap">
                          {log.adminEmail}
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <Badge variant="outline">{log.action}</Badge>
                        </td>
                        <td className="px-5 py-3 text-muted-foreground text-[11.5px]">
                          {log.details}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Confirmation Modals */}
      <ConfirmActionModal
        isOpen={maintenanceConfirmModal}
        title={`${maintenanceEnabled ? 'Disable' : 'Enable'} Platform Maintenance Mode`}
        description={
          maintenanceEnabled
            ? 'Restore user access across all mobile wallet applications?'
            : 'Display the System Upgrade screen on all mobile wallet apps, blocking deposits and payouts?'
        }
        variant={maintenanceEnabled ? 'primary' : 'destructive'}
        confirmText={maintenanceEnabled ? 'Restore Live Services' : 'Activate Maintenance Mode'}
        isLoading={maintenanceSaving}
        onConfirm={confirmToggleMaintenance}
        onCancel={() => setMaintenanceConfirmModal(false)}
      />

      <ConfirmActionModal
        isOpen={confirmModalConfig.isOpen}
        title={confirmModalConfig.title}
        description={confirmModalConfig.description}
        variant={confirmModalConfig.variant}
        isLoading={confirmLoading}
        onConfirm={confirmModalConfig.onConfirm}
        onCancel={() => {
          if (!confirmLoading) {
            setConfirmModalConfig((prev) => ({ ...prev, isOpen: false }));
          }
        }}
      />
    </PageReveal>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-6 pb-12" aria-busy="true">
          <Skeleton className="h-6 w-44" />
          <TableSkeleton rows={4} />
        </div>
      }
    >
      <SettingsPageInner />
    </Suspense>
  );
}
