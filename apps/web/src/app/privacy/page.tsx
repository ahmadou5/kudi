import type { Metadata } from 'next';
import { LegalPageShell, type LegalSection } from '@/components/pages/legal-shell';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'Learn how Kudi collects, uses, and protects your information when you use our multi-chain stablecoin wallet and Naira payout services.',
  alternates: {
    canonical: '/privacy',
  },
};

const SECTIONS: LegalSection[] = [
  {
    id: 'approach',
    title: '1. Our Approach to Privacy & Custody Architecture',
    paragraphs: [
      'Kudi is designed around transparency, security, and data minimization. We collect only the information required to operate our wallet interface, manage deposit sweeping and internal USDC-equivalent balances, comply with applicable Nigerian and international anti-money laundering (AML) regulations, and deliver instant Naira bank payouts.',
      'Under our current operational track (Track A), Kudi provisions user sign-in via Privy embedded authentication and operates deposit and settlement sweep wallets via Privy server-managed wallet infrastructure with automated gas sponsorship. This architecture is not purely non-custodial: deposit addresses are programmatically swept into Kudi settlement liquidity to credit your spendable ledger balance. In production Track B deployments, deposit custody may alternatively be operated through licensed Virtual Asset Service Provider (VASP) partners.',
    ],
    bullets: [
      'Kudi support will never ask for your wallet PIN, email OTP, or any external wallet recovery phrase.',
      'Public blockchain transactions on Solana, Monad EVM (and other supported EVM networks), and Stellar are permanently recorded on public ledgers outside our control.',
    ],
  },
  {
    id: 'information-collected',
    title: '2. Information We Collect',
    paragraphs: [
      'Depending on how you use Kudi, we may collect and process the following categories of information:',
    ],
    bullets: [
      'Account & Contact Data: Email address used for OTP authentication via Privy and support communications.',
      'Identity Verification (KYC) Data: When you verify your identity to unlock Tier 1 (₦100,000/day) or Tier 2 (up to ₦5,000,000/day) Naira payout limits, our licensed verification partners (such as Dojah or Sumsub) process your BVN, NIN, government ID, and liveness check with your explicit consent.',
      'Wallet & Deposit Telemetry: Deposit wallet addresses across Solana, Monad EVM (and configured EVM chains), and Stellar, on-chain transaction hashes, sweep status, and internal ledger entries.',
      'Payout & Transaction Metadata: Recipient bank code, NUBAN account number, account name returned by NIBSS name enquiry, locked FX rate snapshot, settlement fee, and payout status.',
      'Technical & Diagnostic Data: Basic device model, app version, crash logs, and anti-fraud telemetry needed to keep the service reliable.',
    ],
  },
  {
    id: 'how-we-use',
    title: '3. How We Use Information',
    paragraphs: [
      'We use collected information strictly to provide, secure, and improve Kudi:',
    ],
    bullets: [
      'Provision deposit addresses, monitor on-chain confirmations across Solana, Monad EVM, and Stellar, and execute automated gas-sponsored sweeps into settlement liquidity.',
      'Execute and settle Naira payouts via our regulated payment partners and automatic failover rails.',
      'Verify identity, enforce tiered transaction limits, and detect fraud or unauthorized access.',
      'Provide transaction receipts, rate snapshots, and responsive customer support.',
    ],
  },
  {
    id: 'sharing',
    title: '4. How Information Is Shared',
    paragraphs: [
      'We never sell your personal data. We share limited information only with trusted infrastructure providers necessary to deliver the service:',
    ],
    bullets: [
      'Wallet & Authentication Infrastructure (Privy) for embedded authentication and server-managed deposit/sweep wallet operations under Track A.',
      'KYC & Compliance Providers (e.g., Dojah, Sumsub) for identity verification and regulatory screening.',
      'Licensed Naira Settlement & Banking Partners (e.g., Bachs VA, Squad GTCO, Monnify, and NIBSS NIP rails) to complete bank transfers.',
      'Legal & Regulatory Authorities when required by valid law, court order, or financial compliance obligations.',
    ],
  },
  {
    id: 'security-retention',
    title: '5. Data Security & Retention',
    paragraphs: [
      'All data in transit is encrypted using modern TLS, server-managed wallet keys and signing credentials are protected behind hardware-backed access controls and authorization policies, and compliance records are stored with cryptographic audit logs. We retain transaction and KYC records only for as long as necessary to satisfy statutory financial record-keeping obligations and resolve disputes.',
    ],
  },
  {
    id: 'your-rights',
    title: '6. Your Privacy Choices & Rights',
    paragraphs: [
      'Subject to applicable law (including the Nigeria Data Protection Act), you may request access to, correction of, or deletion of your personal data, or withdraw consent for optional processing. Certain financial, ledger, and AML records must be retained for legally mandated periods.',
    ],
  },
  {
    id: 'contact',
    title: '7. Contact Us',
    paragraphs: [
      'If you have questions about this Privacy Policy or wish to exercise your privacy rights, email us at support@kudi.app with the subject line "Privacy Request".',
    ],
  },
];

export default function PrivacyPage() {
  return (
    <LegalPageShell
      eyebrow="LEGAL & PRIVACY"
      title="Privacy Policy"
      lastUpdated="April 2026"
      intro='This Privacy Policy explains how Kudi ("we", "our", or "us") collects, uses, stores, and protects information when you visit our website, install the Kudi mobile application, or use our multi-chain stablecoin-to-Naira payout services.'
      sections={SECTIONS}
    />
  );
}
