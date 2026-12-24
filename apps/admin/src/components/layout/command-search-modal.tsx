'use client';

import { useEffect, useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Search,
  X,
  ChevronRight,
  User as UserIcon,
  ArrowUpRight,
  type LucideIcon,
} from 'lucide-react';
import { loadUsers, loadTransactions, AdminUser, AdminSpendTransaction } from '@/lib/admin-data';
import { formatNGN, formatUSDC, truncateReference } from '@/lib/format';
import { NAV_ITEMS } from './nav-config';
import { MOTION_DURATION, MOTION_EASE } from '@/components/motion/primitives';

type SearchEntry = {
  href: string;
  title: string;
  sub: string;
  category: string;
  Icon: LucideIcon;
};

const STATIC_SEARCH_ITEMS: SearchEntry[] = NAV_ITEMS.map((item) => ({
  href: item.href,
  title: item.label,
  sub: item.description,
  category: item.group === 'PROJECT' ? 'Pages' : item.group === 'TREASURY' ? 'Treasury' : 'System',
  Icon: item.Icon,
}));

export function CommandSearchModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [usersCache, setUsersCache] = useState<AdminUser[]>([]);
  const [txCache, setTxCache] = useState<AdminSpendTransaction[]>([]);
  const [loadedEntities, setLoadedEntities] = useState(false);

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
          (u.fullName || '').toLowerCase().includes(q) ||
          (u.email || '').toLowerCase().includes(q) ||
          (u.phoneNumber || '').toLowerCase().includes(q)
      )
      .slice(0, 5)
      .map((u) => ({
        href: `/users/${u.id}`,
        title: u.fullName || u.email || u.id,
        sub: `${u.email || u.phoneNumber || u.id} · ${u.kycTier} · ${formatUSDC(u.balanceUSDC)}`,
        category: 'User',
        Icon: UserIcon,
      }));

    const txMatches: SearchEntry[] = txCache
      .filter(
        (tx) =>
          (tx.reference || '').toLowerCase().includes(q) ||
          (tx.userName || '').toLowerCase().includes(q) ||
          (tx.recipientAccountNumber || '').includes(q)
      )
      .slice(0, 5)
      .map((tx) => ({
        href: `/transactions?ref=${encodeURIComponent(tx.reference || tx.id)}`,
        title: truncateReference(tx.reference),
        sub: `${tx.userName || tx.userEmail || tx.userId} · ${formatNGN(tx.amountNGN)} · ${tx.status}`,
        category: 'Payout',
        Icon: ArrowUpRight,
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

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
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

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="command-palette-overlay"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: MOTION_DURATION.fast }}
          className="fixed inset-0 z-50 flex items-start justify-center pt-20 px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Command palette"
        >
          <div
            onClick={onClose}
            className="fixed inset-0 bg-black/65"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, scale: reduced ? 1 : 0.98, y: reduced ? 0 : -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: reduced ? 1 : 0.98 }}
            transition={{ duration: MOTION_DURATION.base, ease: MOTION_EASE.standard }}
            className="relative z-10 w-full max-w-xl overflow-hidden rounded-xl border border-border bg-card shadow-popover"
          >
            {/* Search Input Bar */}
            <div className="flex items-center gap-3 border-b border-border px-4 py-3">
              <Search className="h-4 w-4 text-muted-foreground shrink-0" />
              <input
                type="text"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages, users (name/email), or tx refs..."
                className="flex-1 bg-transparent font-mono text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <kbd className="hidden sm:inline-block rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                ESC
              </kbd>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close command palette"
                className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Search Result List */}
            <div className="max-h-80 overflow-y-auto p-1.5 divide-y divide-border/40">
              {filtered.length === 0 ? (
                <div className="py-10 text-center text-xs text-muted-foreground font-mono">
                  No matching pages, users, or transactions for &quot;{query}&quot;
                </div>
              ) : (
                filtered.map((item, idx) => {
                  const Icon = item.Icon;
                  const isHighlighted = idx === activeIndex;
                  return (
                    <button
                      key={`${item.category}-${item.href}-${item.title}-${idx}`}
                      type="button"
                      onClick={() => navigateTo(item.href)}
                      onMouseEnter={() => setActiveIndex(idx)}
                      className={`flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-xs transition-colors group cursor-pointer ${
                        isHighlighted ? 'bg-secondary text-foreground' : 'hover:bg-secondary/60'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-border bg-muted/60 text-muted-foreground group-hover:text-foreground transition-colors">
                          <Icon className="h-3.5 w-3.5" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-foreground flex items-center gap-2">
                            <span className="truncate">{item.title}</span>
                            <span className="rounded border border-border bg-muted px-1.5 py-0.5 text-[9.5px] font-mono text-muted-foreground shrink-0">
                              {item.category}
                            </span>
                          </div>
                          <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                            {item.sub}
                          </div>
                        </div>
                      </div>
                      <ChevronRight
                        className={`h-3.5 w-3.5 text-muted-foreground shrink-0 transition-opacity ${
                          isHighlighted ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      />
                    </button>
                  );
                })
              )}
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between border-t border-border bg-muted/30 px-4 py-2 text-[10.5px] font-mono text-muted-foreground">
              <span>↑↓ Navigate · ↵ Open · Esc Dismiss</span>
              <span>⌘K Command Palette</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
