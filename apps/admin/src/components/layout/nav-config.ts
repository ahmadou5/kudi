import {
  LayoutGrid,
  ArrowUpRight,
  ArrowDownLeft,
  Users,
  ShieldCheck,
  Landmark,
  Activity,
  Network,
  Megaphone,
  Briefcase,
  LifeBuoy,
  Settings2,
  Scale,
  Terminal,
  ArrowLeftRight,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

export type NavBadgeKey = 'alerts' | 'kyc' | 'support' | 'careers';

export type NavItem = {
  href: string;
  label: string;
  description: string;
  group: 'PROJECT' | 'TREASURY' | 'SYSTEM';
  Icon: LucideIcon;
  exact: boolean;
  badgeKey?: NavBadgeKey;
};

export const NAV_ITEMS: NavItem[] = [
  {
    href: '/dashboard',
    label: 'Overview',
    description: 'Operations overview, settlement volume & KPI metrics',
    group: 'PROJECT',
    Icon: LayoutGrid,
    exact: true,
  },
  {
    href: '/transactions',
    label: 'Spend Payouts',
    description: 'Fiat NIP disbursements to Nigerian banks',
    group: 'PROJECT',
    Icon: ArrowUpRight,
    exact: false,
  },
  {
    href: '/deposits',
    label: 'Deposits',
    description: 'On-chain custody inflows & treasury sweep status',
    group: 'PROJECT',
    Icon: ArrowDownLeft,
    exact: false,
    badgeKey: 'alerts',
  },
  {
    href: '/users',
    label: 'Users & Wallets',
    description: 'Customer directory, KYC tiers & float balances',
    group: 'PROJECT',
    Icon: Users,
    exact: false,
  },
  {
    href: '/early-access',
    label: 'Early Access',
    description: 'Waitlist signups & product update email campaigns',
    group: 'PROJECT',
    Icon: Sparkles,
    exact: false,
  },
  {
    href: '/kyc',
    label: 'KYC Desk',
    description: 'Dojah / Sumsub BVN & NIN verification queue',
    group: 'PROJECT',
    Icon: ShieldCheck,
    exact: false,
    badgeKey: 'kyc',
  },
  {
    href: '/support',
    label: 'Support Desk',
    description: 'Customer transaction issues & direct support replies',
    group: 'PROJECT',
    Icon: LifeBuoy,
    exact: false,
    badgeKey: 'support',
  },
  {
    href: '/wallet',
    label: 'Payout Rails',
    description: 'Monnify, Bachs & Squad float pools and failover router',
    group: 'TREASURY',
    Icon: Landmark,
    exact: false,
  },
  {
    href: '/reconciliation',
    label: 'Reconciliation',
    description: 'Crypto deposits vs fiat payouts, mismatch delta & CSV audit',
    group: 'TREASURY',
    Icon: Scale,
    exact: false,
  },
  {
    href: '/multi-currency',
    label: 'Multi-Currency',
    description: 'USD, EUR, GBP & NGN conversions, balances & global payouts',
    group: 'TREASURY',
    Icon: ArrowLeftRight,
    exact: false,
  },
  {
    href: '/rates',
    label: 'FX Rate Engine',
    description: 'Oracle feeds, spread buffer & manual rate overrides',
    group: 'TREASURY',
    Icon: Activity,
    exact: false,
  },
  {
    href: '/chains',
    label: 'Chains & Custody',
    description: 'Deposit listeners, RPC endpoints & custody mode',
    group: 'TREASURY',
    Icon: Network,
    exact: false,
  },
  {
    href: '/notifications',
    label: 'Broadcasts',
    description: 'Expo push notifications & customer announcements',
    group: 'SYSTEM',
    Icon: Megaphone,
    exact: false,
  },
  {
    href: '/careers',
    label: 'Careers',
    description: 'Open positions & talent network applications',
    group: 'SYSTEM',
    Icon: Briefcase,
    exact: false,
    badgeKey: 'careers',
  },
  {
    href: '/system',
    label: 'Server Health',
    description: 'Live VPS health, PM2 processes, worker heartbeats & logs',
    group: 'SYSTEM',
    Icon: Terminal,
    exact: false,
  },
  {
    href: '/settings',
    label: 'Settings',
    description: 'Maintenance, vaults, compliance, telemetry & audit log',
    group: 'SYSTEM',
    Icon: Settings2,
    exact: false,
  },
];

export const NAV_GROUPS: Array<{ title: 'PROJECT' | 'TREASURY' | 'SYSTEM'; items: NavItem[] }> = [
  { title: 'PROJECT', items: NAV_ITEMS.filter((i) => i.group === 'PROJECT') },
  { title: 'TREASURY', items: NAV_ITEMS.filter((i) => i.group === 'TREASURY') },
  { title: 'SYSTEM', items: NAV_ITEMS.filter((i) => i.group === 'SYSTEM') },
];

