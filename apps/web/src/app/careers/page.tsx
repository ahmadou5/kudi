import type { Metadata } from 'next';
import { CareersView } from '@/components/pages/careers-view';

export const metadata: Metadata = {
  title: 'Careers — Build the Future of Money',
  description:
    'Join the Kudi team building self-custodial stablecoin-to-Naira payment rails across Nigeria and the diaspora. Explore our values and join our talent network.',
  alternates: {
    canonical: '/careers',
  },
};

export default function CareersPage() {
  return <CareersView />;
}

