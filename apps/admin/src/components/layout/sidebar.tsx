'use client';

import Link from 'next/link';
import { useEffect, useState, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  LayoutGrid,
  ArrowUpRight,
  ArrowDownLeft,
  Users,
  ShieldCheck,
  Landmark,
  Activity,
  Network,
  Bell,
  Megaphone,
  Settings2,
  Menu,
  X,
  Search,
  PanelLeftClose,
  PanelLeftOpen,
  MoreVertical,
  Download,
  Sun,
  Moon,
  LogOut,
  AlertTriangle,
  CheckCircle2,
  ChevronsUpDown,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { loadKycQueue, loadOperatorAlerts, OperatorAlert } from '@/lib/admin-data';
import { CommandSearchModal } from './command-search-modal';

const navGroups = [
  {
    title: 'PROJECT',
    items: [
      { href: '/dashboard', label: 'Overview', Icon: LayoutGrid, exact: true },
      { href: '/transactions', label: 'Spend Payouts', Icon: ArrowUpRight, exact: false },
      { href: '/deposits', label: 'Deposits', Icon: ArrowDownLeft, exact: false, badgeKey: 'alerts' as const },
      { href: '/users', label: 'Users & Wallets', Icon: Users, exact: false },
      { href: '/kyc', label: 'KYC Desk', Icon: ShieldCheck, exact: false, badgeKey: 'kyc' as const },
    ],
  },
  {
    title: 'TREASURY',
    items: [
      { href: '/wallet', label: 'Payout Rails', Icon: Landmark, exact: false },
      { href: '/rates', label: 'FX Rate Engine', Icon: Activity, exact: false },
      { href: '/chains', label: 'Chains & Custody', Icon: Network, exact: false },
    ],
  },
  {
    title: 'SYSTEM',
    items: [
      { href: '/notifications', label: 'Broadcasts', Icon: Megaphone, exact: false },
      { href: '/settings', label: 'Settings', Icon: Settings2, exact: false },
    ],
  },
];

function isRouteActive(pathname: string, href: string, exact: boolean) {
  if (exact) return pathname === href;
  if (pathname === href) return true;
  return pathname.startsWith(`${href}/`);
}

export function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [isDark, setIsDark] = useState(true);
  const [adminUser, setAdminUser] = useState<{ name: string; email: string; initials: string }>({
    name: 'Ops Admin',
    email: 'admin@kudi.app',
    initials: 'OA',
  });
  const [counts, setCounts] = useState<{ kyc: number; alerts: number }>({ kyc: 0, alerts: 0 });
  const [alertsList, setAlertsList] = useState<OperatorAlert[]>([]);

  const profileRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
    setProfileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const savedCollapsed = localStorage.getItem('kudi_sidebar_collapsed');
    if (savedCollapsed === 'true') setCollapsed(true);

    const storedTheme = localStorage.getItem('kudi_theme');
    if (storedTheme === 'light') {
      document.documentElement.classList.remove('dark');
      setIsDark(false);
    } else {
      document.documentElement.classList.add('dark');
      setIsDark(true);
    }

    const match = document.cookie.match(/(^| )kudi_admin_user=([^;]+)/);
    if (match) {
      try {
        const user = JSON.parse(decodeURIComponent(match[2]));
        const name = (user.name ?? user.fullName ?? 'Administrator').trim();
        const email = (user.email ?? 'admin@kudi.app').trim();
        const initials =
          name
            .split(' ')
            .filter(Boolean)
            .map((w: string) => w[0])
            .join('')
            .slice(0, 2)
            .toUpperCase() || 'AD';
        setAdminUser({ name, email, initials });
      } catch {}
    }
  }, []);

  useEffect(() => {
    Promise.all([loadKycQueue(), loadOperatorAlerts()])
      .then(([kyc, alerts]) => {
        const openAlerts = alerts.filter((a) => a.status !== 'RESOLVED');
        setAlertsList(openAlerts);
        setCounts({
          kyc: kyc.filter((k) => k.status === 'PENDING').length,
          alerts: openAlerts.length,
        });
      })
      .catch(() => {});
  }, [pathname]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('kudi_sidebar_collapsed', String(next));
      return next;
    });
  };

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

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  }

  const totalNotifs = counts.alerts + counts.kyc;

  const renderSidebarInner = (isCompact: boolean) => (
    <div className="flex h-full flex-col justify-between select-none">
      <div className="flex flex-col min-h-0 flex-1 overflow-y-auto">
        {/* Top Row: Logo + Collapse + Search + Notifications (Expo.dev exact layout) */}
        <div
          className={cn(
            'px-3 pt-3 pb-2',
            isCompact
              ? 'flex flex-col items-center gap-2.5'
              : 'flex items-center justify-between gap-2'
          )}
        >
          <Link href="/dashboard" className="flex items-center gap-2 min-w-0" title="Kudi Ops">
            <img
              src="/logos/kudi-icon.png"
              alt="Kudi"
              className="h-6 w-6 shrink-0 rounded-md object-cover"
            />
            {!isCompact && (
              <span className="font-mono text-[15px] font-bold tracking-tight text-foreground truncate">
                Kudi
              </span>
            )}
          </Link>

          <div
            className={cn(
              'flex items-center',
              isCompact ? 'flex-col gap-1.5' : 'gap-0.5'
            )}
          >
            <button
              type="button"
              onClick={toggleCollapsed}
              title={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={isCompact ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
            >
              {isCompact ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>

            <button
              id="global-search-trigger"
              type="button"
              onClick={() => setSearchOpen(true)}
              title="Search (⌘K)"
              aria-label="Search"
              className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
            >
              <Search className="h-4 w-4" />
            </button>

            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((o) => !o)}
                title="Alerts & Notifications"
                aria-label="Notifications"
                className="relative grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground transition-colors cursor-pointer"
              >
                <Bell className="h-4 w-4" />
                {totalNotifs > 0 && (
                  <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </button>

              {notifOpen && (
                <div className="fixed lg:absolute left-14 lg:left-0 top-12 lg:top-9 z-50 w-72 rounded-xl border border-border bg-popover p-3 shadow-glow animate-slide-up">
                  <div className="flex items-center justify-between pb-2 border-b border-border">
                    <span className="font-mono text-xs font-bold text-foreground">Ops Inbox</span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {totalNotifs} pending
                    </span>
                  </div>
                  <div className="py-2 space-y-2 max-h-60 overflow-y-auto">
                    {counts.kyc > 0 && (
                      <Link
                        href="/kyc"
                        className="flex items-center justify-between rounded-lg bg-muted/60 px-2.5 py-2 text-xs hover:bg-secondary transition-colors"
                      >
                        <span className="flex items-center gap-2 text-foreground">
                          <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                          <span>{counts.kyc} KYC review{counts.kyc > 1 ? 's' : ''}</span>
                        </span>
                        <span className="font-mono text-[10px] text-emerald-400">Open →</span>
                      </Link>
                    )}
                    {alertsList.slice(0, 3).map((a) => (
                      <Link
                        key={a.id}
                        href="/deposits"
                        className="block rounded-lg bg-muted/60 px-2.5 py-2 text-xs hover:bg-secondary transition-colors"
                      >
                        <div className="flex items-center gap-1.5 font-medium text-foreground">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                          <span className="truncate">{a.title}</span>
                        </div>
                        <p className="text-[11px] text-muted-foreground truncate mt-0.5">{a.body}</p>
                      </Link>
                    ))}
                    {totalNotifs === 0 && (
                      <div className="py-4 text-center text-xs text-muted-foreground flex flex-col items-center gap-1.5">
                        <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                        <span>All queues are clear</span>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Workspace & Project Switcher Pills (Expo.dev style) */}
        <div className={cn('px-2.5 py-2 space-y-1.5', isCompact && 'flex flex-col items-center px-1.5')}>
          <Link
            href="/dashboard"
            title="Kudi Operations Workspace"
            className={cn(
              'flex items-center rounded-full border border-border bg-card/80 hover:bg-secondary/70 transition-colors',
              isCompact ? 'h-9 w-9 justify-center' : 'justify-between px-2.5 py-1.5'
            )}
          >
            <span className="flex items-center gap-2 min-w-0">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-400 font-mono text-[10px] font-bold">
                {adminUser.initials.slice(0, 1)}
              </span>
              {!isCompact && (
                <span className="text-xs font-medium text-foreground truncate">
                  {adminUser.name}
                </span>
              )}
            </span>
            {!isCompact && <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
          </Link>

          <Link
            href="/chains"
            title="kudi · Metropolis"
            className={cn(
              'flex items-center rounded-full border border-border bg-card/80 hover:bg-secondary/70 transition-colors',
              isCompact ? 'h-9 w-9 justify-center' : 'justify-between px-2.5 py-1.5'
            )}
          >
            <span className="flex items-center gap-2 min-w-0">
              <img
                src="/logos/kudi-icon.png"
                alt="kudi"
                className="h-5 w-5 shrink-0 rounded-full object-cover"
              />
              {!isCompact && (
                <span className="font-mono text-xs text-foreground truncate">kudi</span>
              )}
            </span>
            {!isCompact && <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
          </Link>
        </div>

        {/* Navigation Groups */}
        <nav className={cn('py-2 space-y-4', isCompact ? 'px-1.5' : 'px-2.5')}>
          {navGroups.map((group) => (
            <div key={group.title} className="space-y-0.5">
              {!isCompact ? (
                <p className="px-2.5 pb-1 font-mono text-[10px] tracking-[0.12em] text-muted-foreground/70">
                  {group.title}
                </p>
              ) : (
                <div className="mx-2 my-1.5 border-t border-border/60" />
              )}
              {group.items.map((item) => {
                const active = isRouteActive(pathname, item.href, item.exact);
                const Icon = item.Icon;
                const badgeCount = item.badgeKey ? counts[item.badgeKey] : 0;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    title={isCompact ? item.label : undefined}
                    className={cn(
                      'relative flex items-center rounded-lg text-[13px] font-medium transition-colors duration-150',
                      isCompact
                        ? 'h-9 w-9 mx-auto justify-center'
                        : 'justify-between gap-2 px-2.5 py-1.5',
                      active
                        ? 'bg-secondary text-foreground'
                        : 'text-muted-foreground hover:bg-secondary/50 hover:text-foreground'
                    )}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={cn(
                          'h-4 w-4 shrink-0',
                          active ? 'text-foreground' : 'text-muted-foreground'
                        )}
                      />
                      {!isCompact && <span className="truncate">{item.label}</span>}
                    </span>
                    {!isCompact && badgeCount > 0 && (
                      <span
                        className={cn(
                          'rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none',
                          item.badgeKey === 'alerts'
                            ? 'bg-amber-500/15 text-amber-400'
                            : 'bg-emerald-500/15 text-emerald-400'
                        )}
                      >
                        {badgeCount}
                      </span>
                    )}
                    {isCompact && badgeCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    )}
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Bottom Profile Trigger + Expo.dev Floating Popover Menu */}
      <div className="relative border-t border-border/60 p-2" ref={profileRef}>
        {profileOpen && (
          <div
            className={cn(
              'absolute bottom-14 z-50 w-52 rounded-xl border border-border bg-popover p-1.5 shadow-glow animate-slide-up',
              isCompact ? 'left-2' : 'left-2 right-2 w-auto'
            )}
          >
            <button
              type="button"
              onClick={() => {
                setProfileOpen(false);
                window.open('/api/admin/reconciliation/export-csv', '_blank');
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5 text-muted-foreground" />
              <span>Export Audit CSV</span>
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs text-foreground hover:bg-secondary transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-2.5">
                {isDark ? <Sun className="h-3.5 w-3.5 text-muted-foreground" /> : <Moon className="h-3.5 w-3.5 text-muted-foreground" />}
                <span>Theme</span>
              </span>
              <span className="font-mono text-[10px] text-muted-foreground">{isDark ? 'Dark' : 'Light'}</span>
            </button>
            <Link
              href="/settings"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-foreground hover:bg-secondary transition-colors"
            >
              <Settings2 className="h-3.5 w-3.5 text-muted-foreground" />
              <span>System settings</span>
            </Link>
            <div className="my-1 border-t border-border" />
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-destructive hover:bg-destructive/10 transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Log out</span>
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => setProfileOpen((o) => !o)}
          className={cn(
            'flex w-full items-center rounded-lg hover:bg-secondary/70 transition-colors cursor-pointer',
            isCompact ? 'h-9 justify-center' : 'justify-between px-2 py-1.5'
          )}
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-emerald-500/20 text-emerald-400 font-mono text-[10px] font-bold">
              {adminUser.initials.slice(0, 1)}
            </span>
            {!isCompact && (
              <span className="truncate text-xs font-medium text-foreground">
                {adminUser.name}
              </span>
            )}
          </span>
          {!isCompact && <MoreVertical className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
        </button>
      </div>
    </div>
  );

  return (
    <>
      <button
        onClick={() => setMobileMenuOpen(true)}
        className="lg:hidden fixed bottom-4 right-4 z-40 grid h-11 w-11 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg"
        aria-label="Open navigation"
      >
        <Menu className="h-5 w-5" />
      </button>

      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-background/70" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-60 max-w-[80vw] bg-sidebar border-r border-border z-10 h-full">
            {renderSidebarInner(false)}
          </aside>
        </div>
      )}

      <aside
        className={cn(
          'hidden lg:block shrink-0 bg-sidebar sticky top-0 h-screen transition-[width] duration-200 ease-out',
          collapsed ? 'w-[56px]' : 'w-[232px]'
        )}
      >
        {renderSidebarInner(collapsed)}
      </aside>

      <CommandSearchModal isOpen={searchOpen} onClose={() => setSearchOpen(false)} />
    </>
  );
}
