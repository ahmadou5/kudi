import type { Metadata } from 'next';
import { LegalPageShell, type LegalSection } from '@/components/pages/legal-shell';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description:
    'Read the Terms of Service governing your access to and use of Kudi multi-chain wallet and instant Naira bank payout services.',
  alternates: {
    canonical: '/terms',
  },
};

const SECTIONS: LegalSection[] = [
  {
    id: 'about',
    title: '1. About Kudi',
    paragraphs: [
      'Kudi provides a multi-chain stablecoin wallet interface and ledger supporting stablecoins on Solana, Monad EVM (and other admin-configured EVM networks), and Stellar, together with access to instant Nigerian Naira (NGN) bank payout rails operated with regulated payment partners.',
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
    id: 'wallet-custody',
    title: '3. Wallet Architecture, Sweep Custody & User Security',
    paragraphs: [
      'Kudi separates the user-facing wallet interface from underlying deposit custody so you can hold a unified USDC-equivalent spendable balance without managing native gas tokens. Under Kudi\'s current operational track (Track A), deposit and settlement sweep wallets are provisioned and managed via Privy server-managed wallet infrastructure with gas sponsorship and automated sweeping into settlement liquidity. Accordingly, Track A deposit addresses are server-managed by Kudi infrastructure rather than purely user-held private keys. In future Track B production deployments, deposit address custody may be delegated to SEC-licensed Virtual Asset Service Provider (VASP) partners.',
      'You remain responsible for safeguarding your account email, device security, biometric lock, and transaction PIN. Because blockchain transfers are irreversible, you are solely responsible for verifying destination addresses, any required Stellar memos, and selected networks (Solana SPL, Monad EVM / supported EVM chains, or Stellar) before sending or depositing digital assets.',
    ],
    bullets: [
      'Sending unsupported tokens or transferring across the wrong network may result in permanent loss of funds.',
      'Kudi support will never ask for your wallet PIN, email OTP, or external wallet recovery phrase.',
    ],
  },
  {
    id: 'payouts-rates',
    title: '4. FX Rates, Fees, Payouts & Failover',
    paragraphs: [
      'Before confirming any Naira payout, Kudi displays the live exchange rate, applicable settlement fee (such as the active flat NGN withdrawal fee and/or percentage fee), verified NUBAN recipient account name, and exact net Naira payout amount.',
    ],
    bullets: [
      'Rates refresh periodically based on live market depth and are locked at the moment you confirm a payout.',
      'Naira payouts settle via NIBSS Instant Payment (NIP) through our active and failover payment partners (such as Bachs VA, Squad GTCO, or Monnify). While most transfers settle in seconds, occasional bank-side delays or reversals may occur.',
      'If a bank transfer cannot be completed after automatic rail failover, Kudi will reverse the unsettled balance to your ledger according to our settlement procedures.',
    ],
  },
  {
    id: 'kyc-limits',
    title: '5. Identity Verification (KYC) & Limits',
    paragraphs: [
      'Spending to Nigerian bank accounts requires identity verification through our hosted compliance providers (such as Dojah or Sumsub). Current standard payout tiers include Tier 1 (up to ₦100,000/day) and Tier 2 (up to ₦5,000,000/day, with a ₦2,000,000 single-transaction limit) upon completing BVN/NIN verification and liveness checks. We may adjust limits or request additional verification to comply with regulatory requirements.',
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
      'Kudi does not provide investment, tax, or legal advice. The Services are provided "as is" and "as available." Digital asset networks (including Solana, Monad EVM, and Stellar) and third-party banking rails can experience congestion or downtime outside our control.',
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
      lastUpdated="April 2026"
      intro='These Terms of Service ("Terms") govern your access to and use of the Kudi website, Android mobile application, multi-chain wallet interface, and Naira payout services.'
      sections={SECTIONS}
    />
  );
}
