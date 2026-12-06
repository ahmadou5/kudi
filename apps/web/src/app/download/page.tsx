import type { Metadata } from 'next';
import { DownloadView } from '@/components/pages/download-view';

export const metadata: Metadata = {
  title: 'Download Kudi for Android & iOS',
  description:
    'Download the signed Kudi Android APK for instant stablecoin-to-Naira bank payouts across 284 Nigerian banks. iOS TestFlight and desktop browser extensions coming soon.',
  alternates: {
    canonical: '/download',
  },
};

export default function DownloadPage() {
  return <DownloadView />;
}

