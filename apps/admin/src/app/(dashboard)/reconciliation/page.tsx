'use client';

import React from 'react';
import { PageHeader } from '@/components/ui/skeleton';
import { PageReveal } from '@/components/motion/primitives';
import { ReconciliationView } from '@/components/ReconciliationView';

export default function ReconciliationPage() {
  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="Financial Reconciliation"
        subtitle="Aggregate on-chain stablecoin deposits vs NGN and global fiat payouts disbursed, mismatch delta, and unbacked exposure."
      />
      <ReconciliationView />
    </PageReveal>
  );
}
