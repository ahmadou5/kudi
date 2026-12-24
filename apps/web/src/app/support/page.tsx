import type { Metadata } from 'next';
import { SupportView } from '@/components/pages/support-view';

export const metadata: Metadata = {
  title: 'Support & Help Center',
  description:
    'Get help with Kudi: Android app setup, depositing Solana USDC, Monad AUSD/USDC, or Stellar USDC, instant Naira bank payouts, KYC tier limits, and wallet security.',
  alternates: {
    canonical: '/support',
  },
};

export default function SupportPage() {
  return <SupportView />;
}

