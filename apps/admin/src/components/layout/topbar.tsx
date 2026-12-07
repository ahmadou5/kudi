'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { LogOut, Search, Sun, Moon, Download, ChevronRight } from 'lucide-react';
import { CommandSearchModal } from './command-search-modal';
import { loadMaintenanceConfig } from '@/lib/admin-data';

const ROUTE_LABELS: Record<string, { section: string; label: string }> = {
  '/dashboard': { section: 'Overview', label: 'Dashboard' },
  '/transactions': { section: 'Overview', label: 'Spend Payouts' },
  '/deposits': { section: 'Overview', label: 'On-Chain Deposits' },
  '/users': { section: 'Overview', label: 'Users & Wallets' },
  '/kyc': { section: 'Overview', label: 'KYC Compliance' },
  '/support': { section: 'Overview', label: 'Support Desk' },
  '/wallet': { section: 'Treasury', label: 'Payout Rails' },
  '/rates': { section: 'Treasury', label: 'FX Rate Engine' },
  '/chains': { section: 'Treasury', label: 'Chains & Custody' },
  '/notifications': { section: 'System', label: 'Broadcasts' },
  '/careers': { section: 'System', label: 'Careers & Talent' },
  '/settings': { section: 'System', label: 'Settings & Audit' },
};

export function Topbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [maintenanceActive, setMaintenanceActive] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => {
      loadMaintenanceConfig()
        .then((m) => {
          if (active && m) setMaintenanceActive(Boolean(m.enabled));
        })
        .catch(() => {});
    };
    check();
    const interval = setInterval(check, 20000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [pathname]);

  useEffect(() => {
    const stored = localStorage.getItem('kudi_theme');
    if (stored === 'light') {
      document.documentElement.classList.remove('dark');
      setIsDark(false);
    } else {
      document.documentElement.classList.add('dark');
      setIsDark(true);
    }
  }, []);

  const toggleTheme = () => {
    if (isDark) {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('kudi_theme', 'light');
      setIsDark(false);
    } else {
      document.documentElement.classList.add('dark');
      localStorage.setItem('kudi_theme', 'dark');
      setIsDark(true);
    }
  };

  const baseSegment = '/' + (pathname.split('/').filter(Boolean)[0] ?? 'dashboard');
  const routeInfo = ROUTE_LABELS[baseSegment] ?? { section: 'Console', label: 'Operations' };
  const isUserDetail = pathname.startsWith('/users/') && pathname.split('/').filter(Boolean).length > 1;

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  const handleExportCSV = () => {
    window.open('/api/admin/reconciliation/export-csv', '_blank');
  };

  return (
    <>
      {maintenanceActive && (
        <div className="bg-destructive/15 border-b border-destructive/30 px-4 py-1.5 text-destructive text-xs font-medium flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 rounded-full bg-destructive" />
            <span>Maintenance mode is active. Customer mobile apps are locked.</span>
          </div>
          <Link href="/settings" className="underline hover:opacity-80 font-semibold">
            Manage
          </Link>
        </div>
      )}

      <header className="sticky top-0 z-30 h-14 border-b border-border bg-background/95 px-4 md:px-6 flex items-center justify-between gap-4">
        {/* Expo.dev-style Breadcrumbs */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-[13px] min-w-0">
          <Link href="/dashboard" className="text-muted-foreground hover:text-foreground transition-colors">
            {routeInfo.section}
          </Link>
          <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
          {isUserDetail ? (
            <>
              <Link href="/users" className="text-muted-foreground hover:text-foreground transition-colors">
                {routeInfo.label}
              </Link>
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground/60 shrink-0" />
              <span className="font-medium text-foreground truncate">Account Detail</span>
            </>
          ) : (
            <span className="font-medium text-foreground truncate">{routeInfo.label}</span>
          )}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <button
            id="global-search-trigger"
            onClick={() => setSearchOpen(true)}
            className="flex items-center gap-2 h-8 rounded-md border border-border bg-card px-2.5 text-xs text-muted-foreground hover:text-foreground hover:border-muted-foreground/40 transition-colors cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Search...</span>
            <kbd className="rounded border border-border bg-muted px-1 py-0.5 text-[10px] font-mono text-muted-foreground">
              ⌘K
            </kbd>
          </button>

          <button
            onClick={handleExportCSV}
            title="Download Compliance Audit CSV"
            className="hidden md:inline-flex items-center gap-1.5 h-8 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Audit CSV</span>
          </button>

          <button
            onClick={toggleTheme}
            title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
            className="grid h-8 w-8 place-items-center rounded-md border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
          >
            {isDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          <button
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 h-8 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-colors cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <CommandSearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
