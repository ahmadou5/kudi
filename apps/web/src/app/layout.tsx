import type { Metadata } from 'next';
import { Space_Mono } from 'next/font/google';
import './globals.css';
import { MotionProvider } from '@/components/motion-primitives';
import { ThemeProvider } from '@/components/theme-provider';
import { Analytics } from '@vercel/analytics/next';

const spaceMono = Space_Mono({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-space-mono',
  display: 'swap',
  fallback: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
});

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://kudi.app';

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: 'Kudi — Hold Stablecoins. Spend Naira to Any Bank.',
    template: '%s | Kudi',
  },
  description:
    'Deposit USDC or AUSD across Solana, Monad, and Stellar and pay any of 284 Nigerian bank accounts in seconds at live P2P rates. Download the Kudi Android APK.',
  alternates: {
    canonical: '/',
  },
  openGraph: {
    type: 'website',
    siteName: 'Kudi',
    title: 'Kudi — Hold Stablecoins. Spend Naira to Any Bank.',
    description:
      'Deposit Solana USDC or Monad AUSD and pay any of 284 Nigerian bank accounts in seconds at live P2P rates.',
    url: SITE_URL,
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Kudi — Hold Stablecoins. Spend Naira to Any Bank.',
    description:
      'Deposit Solana USDC or Monad AUSD and pay any of 284 Nigerian bank accounts in seconds at live P2P rates.',
  },
  icons: {
    icon: '/logos/kudi-icon.png',
    apple: '/logos/kudi-icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark" className={`dark ${spaceMono.variable}`} suppressHydrationWarning>
      <body className="bg-background text-foreground antialiased font-mono">
        <ThemeProvider>
          <MotionProvider>{children}</MotionProvider>
        </ThemeProvider>
        <Analytics />
      </body>
    </html>
  );
}
