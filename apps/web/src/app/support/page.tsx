import type { Metadata } from 'next';
import { SupportView } from '@/components/pages/support-view';

export const metadata: Metadata = {
  title: 'Support & Help Center',
  description:
    'Get help with Kudi: installing the Android APK, depositing Solana USDC or Monad AUSD, instant Naira bank payouts, KYC tier limits, and wallet security.',
  alternates: {
    canonical: '/support',
  },
};

export default function SupportPage() {
  return <SupportView />;
}

