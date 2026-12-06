import type { Metadata } from 'next';
import { LegalPageShell, type LegalSection } from '@/components/pages/legal-shell';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Read the Terms of Service governing your access to and use of Kudi self-custodial wallet and instant Naira bank payout services.',
  alternates: {
    canonical: '/terms',
  },
};

const SECTIONS: LegalSection[] = [
  {
    id: 'about',
    title: '1. About Kudi',
    paragraphs: [
      'Kudi provides a self-custodial digital asset wallet interface supporting stablecoins on Solana and Monad EVM, together with access to instant Nigerian Naira (NGN) bank payout rails operated with licensed financial partners.',
      'By downloading, accessing, or using the Kudi website or mobile application (the "Services"), you agree to be bound by these Terms of Service.',
    ],
  },
  {
    id: 'eligibility',
    title: '2. Eligibility',
    paragraphs: [
      'You must be at least 18 years old and legally capable of entering into a binding agreement to use Kudi. You represent that you are not subject to applicable financial sanctions and will use the Services only in compliance with local laws.',
    ],
  },
  {
    id: 'self-custody',
    title: '3. Your Wallet & Self-Custody',
    paragraphs: [
      'You retain full control and responsibility for your wallet credentials, device security, PIN, and authentication methods. Because blockchain transactions are irreversible, you are solely responsible for verifying destination addresses and selected networks (Solana SPL vs. Monad EVM) before sending digital assets.',
    ],
  },
  {
    id: 'payouts-rates',
    title: '4. FX Rates, Payouts & Failover',
    paragraphs: [
      'Before confirming any Naira payout, Kudi displays the live blended exchange rate, applicable fees (if any), verified NUBAN recipient account name, and exact Naira payout amount.',
    ],
    bullets: [
      'Rates refresh periodically based on live market depth and are locked at the moment you confirm a payout.',
      'Naira payouts settle via NIBSS Instant Payment (NIP) through our primary and standby rails. While most transfers settle in seconds, occasional bank-side delays or reversals may occur.',
      'If a bank transfer cannot be completed after automatic rail failover, Kudi will reverse the unsettled balance according to our settlement procedures.',
    ],
  },
  {
    id: 'kyc-limits',
    title: '5. Identity Verification (KYC) & Limits',
    paragraphs: [
      'Access to higher daily and per-transaction Naira payout tiers (such as Tier 2 limits up to ₦10,000,000/day) requires successful identity verification (BVN/NIN and selfie liveness) through our hosted compliance providers. We may adjust limits or request additional verification to comply with regulatory requirements.',
    ],
  },
  {
    id: 'prohibited',
    title: '6. Prohibited Activities',
    paragraphs: [
      'You agree not to use Kudi for money laundering, terrorist financing, fraud, unauthorized third-party account payouts, sanctions evasion, or any unlawful activity. We reserve the right to suspend payout access where suspicious or prohibited activity is detected.',
    ],
  },
  {
    id: 'disclaimers',
    title: '7. No Financial Advice & Disclaimers',
    paragraphs: [
      'Kudi does not provide investment, tax, or legal advice. The Services are provided "as is" and "as available." Digital asset networks and third-party banking rails can experience congestion or downtime outside our control.',
    ],
  },
  {
    id: 'contact',
    title: '8. Contact Kudi',
    paragraphs: [
      'Questions regarding these Terms of Service can be directed to support@kudi.app.',
    ],
  },
];

export default function TermsPage() {
  return (
    <LegalPageShell
      eyebrow="LEGAL & TERMS"
      title="Terms of Service"
      lastUpdated="December 2026"
      intro='These Terms of Service ("Terms") govern your access to and use of the Kudi website, Android mobile application, self-custodial wallet tools, and Naira payout services.'
      sections={SECTIONS}
    />
  );
}

