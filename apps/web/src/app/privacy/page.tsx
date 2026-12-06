import type { Metadata } from 'next';
import { LegalPageShell, type LegalSection } from '@/components/pages/legal-shell';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'Learn how Kudi collects, uses, and protects your information when you use our self-custodial stablecoin wallet and Naira payout services.',
  alternates: {
    canonical: '/privacy',
  },
};

const SECTIONS: LegalSection[] = [
  {
    id: 'approach',
    title: '1. Our Approach to Privacy',
    paragraphs: [
      'Kudi is designed around self-custody, transparency, and data minimization. We collect only the information required to operate our wallet interface, comply with applicable Nigerian and international anti-money laundering (AML) regulations, and deliver instant Naira bank payouts.',
    ],
    bullets: [
      'Kudi is a self-custodial wallet interface; we never ask for or store your private recovery phrase.',
      'Public blockchain transactions on Solana and Monad are permanently recorded on public ledgers outside our control.',
    ],
  },
  {
    id: 'information-collected',
    title: '2. Information We Collect',
    paragraphs: [
      'Depending on how you use Kudi, we may collect and process the following categories of information:',
    ],
    bullets: [
      'Account & Contact Data: Email address used for OTP authentication and support communications.',
      'Identity Verification (KYC) Data: When you choose to unlock Tier 2 Naira payout limits, our licensed verification partners (Dojah or Sumsub) process your BVN, NIN, government ID, and selfie liveness check with your explicit consent.',
      'Payout & Transaction Metadata: Recipient bank code, NUBAN account number, account name returned by NIBSS name enquiry, locked FX rate snapshot, and payout status.',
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
      'KYC & Compliance Providers (e.g., Dojah, Sumsub) for identity verification.',
      'Licensed Naira Settlement & Banking Partners (e.g., Bachs VA, Squad GTCO, NIBSS NIP rails) to complete bank transfers.',
      'Legal & Regulatory Authorities when required by valid law, court order, or financial compliance obligations.',
    ],
  },
  {
    id: 'security-retention',
    title: '5. Data Security & Retention',
    paragraphs: [
      'All data in transit is encrypted using modern TLS, and sensitive compliance records are stored with strict access controls and cryptographic audit logs. We retain transaction and KYC records only for as long as necessary to satisfy statutory financial record-keeping obligations and resolve disputes.',
    ],
  },
  {
    id: 'your-rights',
    title: '6. Your Privacy Choices & Rights',
    paragraphs: [
      'Subject to applicable law (including the Nigeria Data Protection Act), you may request access to, correction of, or deletion of your personal data, or withdraw consent for optional processing. Certain financial and AML records must be retained for legally mandated periods.',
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
      lastUpdated="December 2026"
      intro='This Privacy Policy explains how Kudi ("we", "our", or "us") collects, uses, stores, and protects information when you visit our website, install the Kudi mobile application, or use our stablecoin-to-Naira payout services.'
      sections={SECTIONS}
    />
  );
}

