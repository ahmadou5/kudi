import type { Metadata } from 'next';
import { Space_Mono } from 'next/font/google';
import './globals.css';
import { ADMIN_APP_TITLE } from '@/lib/session';
import { MotionProvider } from '@/components/motion/primitives';
import { Analytics } from '@vercel/analytics/next';

const spaceMono = Space_Mono({
  subsets: ['latin'],
  weight: ['400', '700'],
  variable: '--font-space-mono',
  display: 'swap',
  fallback: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
});

export const metadata: Metadata = {
  title: `${ADMIN_APP_TITLE} · Monad Metropolis`,
  description: 'Kudi operations console for multi-chain custody deposits, FX oracle feeds, and fiat disbursements.',
  icons: {
    icon: '/logos/kudi-icon.png',
    apple: '/logos/kudi-icon.png',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`dark ${spaceMono.variable}`} suppressHydrationWarning>
      <body className="bg-background text-foreground antialiased font-mono">
        <MotionProvider>{children}</MotionProvider>
        <Analytics />
      </body>
    </html>
  );
}
