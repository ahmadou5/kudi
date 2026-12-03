'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import {
  Search,
  LayoutDashboard,
  Users,
  Layers,
  Repeat,
  ShieldCheck,
  Building2,
  Sliders,
  Bell,
  Settings,
  X,
  ChevronRight,
  TrendingUp,
  User as UserIcon,
} from 'lucide-react';
import { loadUsers, loadTransactions, AdminUser, AdminSpendTransaction } from '@/lib/admin-data';

type SearchEntry = {
  href: string;
  title: string;
  sub: string;
  category: string;
  Icon: typeof Search;
};

const STATIC_SEARCH_ITEMS: SearchEntry[] = [
  { href: '/dashboard', title: 'Dashboard', sub: 'Operations overview & KPI metrics', category: 'Pages', Icon: LayoutDashboard },
  { href: '/transactions', title: 'Spend Transactions', sub: 'Fiat NIP disbursements to Nigerian banks', category: 'Pages', Icon: Repeat },
  { href: '/deposits', title: 'On-Chain Deposits', sub: 'Monad Metropolis AUSD & Solana USDC feeds', category: 'Pages', Icon: Layers },
  { href: '/users', title: 'User Accounts', sub: 'Customer directory & wallet balances', category: 'Pages', Icon: Users },
  { href: '/kyc', title: 'KYC Compliance Desk', sub: 'Dojah / Sumsub BVN & NIN verification reviews', category: 'Compliance', Icon: ShieldCheck },
  { href: '/wallet', title: 'Payout Rails & Treasury', sub: 'Bachs, Squad failover switch', category: 'Finance', Icon: Building2 },
  { href: '/rates', title: 'Rate Engine & FX Oracle', sub: 'Live FX oracle & manual spread overrides', category: 'Finance', Icon: TrendingUp },
  { href: '/chains', title: 'Chain Configurations', sub: 'Monad & EVM listener contract parameters', category: 'Infrastructure', Icon: Sliders },
  { href: '/notifications', title: 'Broadcast Alerts', sub: 'Push alerts & email to customer wallets', category: 'Tools', Icon: Bell },
  { href: '/settings', title: 'System Settings', sub: 'Maintenance mode, compliance limits & audit logs', category: 'Settings', Icon: Settings },
];

export function CommandSearchModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [usersCache, setUsersCache] = useState<AdminUser[]>([]);
  const [txCache, setTxCache] = useState<AdminSpendTransaction[]>([]);
  const [loadedEntities, setLoadedEntities] = useState(false);

  // Lazy-load live users & transactions the first time the modal opens
  useEffect(() => {
    if (!isOpen || loadedEntities) return;
    setLoadedEntities(true);
    Promise.all([loadUsers(), loadTransactions()])
      .then(([u, t]) => {
        setUsersCache(u);
        setTxCache(t);
      })
      .catch(() => {});
  }, [isOpen, loadedEntities]);

  const filtered = useMemo<SearchEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const pageMatches = STATIC_SEARCH_ITEMS.filter(
      (item) =>
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.sub.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
    );

    if (q.length < 2) return pageMatches;

    const userMatches: SearchEntry[] = usersCache
      .filter(
        (u) =>
          u.fullName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          u.phoneNumber.toLowerCase().includes(q)
      )
      .slice(0, 5)
      .map((u) => ({
        href: `/users/${u.id}`,
        title: u.fullName,
        sub: `${u.email || u.phoneNumber} · ${u.kycTier} · $${u.balanceUSDC.toFixed(2)}`,
        category: 'User',
        Icon: UserIcon,
      }));

    const txMatches: SearchEntry[] = txCache
      .filter(
        (tx) =>
          tx.reference.toLowerCase().includes(q) ||
          tx.userName.toLowerCase().includes(q) ||
          tx.recipientAccountNumber.includes(q)
      )
      .slice(0, 5)
      .map((tx) => ({
        href: `/transactions`,
        title: tx.reference,
        sub: `${tx.userName} · ₦${tx.amountNGN.toLocaleString('en-NG')} · ${tx.status}`,
        category: 'Transaction',
        Icon: Repeat,
      }));

    return [...userMatches, ...txMatches, ...pageMatches];
  }, [query, usersCache, txCache]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, isOpen]);

  const navigateTo = (href: string) => {
    onClose();
    setQuery('');
    router.push(href);
  };

  // Keyboard shortcuts (⌘K / Ctrl+K, Esc, ↑, ↓, Enter)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        if (isOpen) onClose();
        else {
          const searchBtn = document.getElementById('global-search-trigger');
          searchBtn?.click();
        }
        return;
      }
      if (!isOpen) return;
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length ? (prev - 1 + filtered.length) % filtered.length : 0));
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        navigateTo(filtered[activeIndex].href);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, filtered, activeIndex]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4 bg-background/80 backdrop-blur-md animate-fade-in">
      <div className="fixed inset-0" onClick={onClose} aria-hidden="true" />

      <div className="relative w-full max-w-xl overflow-hidden rounded-2xl border border-border/80 bg-card p-0 shadow-glow backdrop-blur-xl z-10 animate-slide-up">
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 border-b border-border/80 px-4 py-3.5">
          <Search className="h-5 w-5 text-muted-foreground shrink-0" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search pages, users (name/email), or transaction refs..."
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <button
            onClick={onClose}
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search Result List */}
        <div className="max-h-80 overflow-y-auto p-2 divide-y divide-border/30">
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted-foreground">
              No matching pages, users, or transactions found for &quot;{query}&quot;
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.Icon;
              const isHighlighted = idx === activeIndex;
              return (
                <button
                  key={`${item.category}-${item.href}-${item.title}-${idx}`}
                  onClick={() => navigateTo(item.href)}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs transition-colors group ${
                    isHighlighted ? 'bg-muted/80' : 'hover:bg-muted/60'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-border/80 bg-muted/60 text-muted-foreground group-hover:text-foreground transition-colors">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-foreground flex items-center gap-2">
                        <span className="truncate">{item.title}</span>
                        <span className="rounded-full bg-muted px-2 py-0.2 text-[10px] font-mono text-muted-foreground shrink-0">
                          {item.category}
                        </span>
                      </div>
                      <div className="text-[11px] text-muted-foreground truncate">{item.sub}</div>
                    </div>
                  </div>
                  <ChevronRight className={`h-4 w-4 text-muted-foreground shrink-0 transition-opacity ${isHighlighted ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`} />
                </button>
              );
            })
          )}
        </div>

        {/* Footer info */}
        <div className="flex items-center justify-between border-t border-border/80 bg-muted/30 px-4 py-2 text-[11px] text-muted-foreground">
          <span>↑↓ Navigate · Enter Open · Esc Dismiss</span>
          <span className="font-mono">Kudi Ops</span>
        </div>
      </div>
    </div>
  );
}
