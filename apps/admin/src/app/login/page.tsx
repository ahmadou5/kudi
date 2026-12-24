'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ArrowRight } from 'lucide-react';

function sanitizeNextPath(raw: string | null): string {
  if (!raw) return '/dashboard';
  const trimmed = raw.trim();
  if (
    !trimmed.startsWith('/') ||
    trimmed.startsWith('//') ||
    trimmed.startsWith('/\\') ||
    trimmed.includes('://') ||
    trimmed.includes('\\') ||
    trimmed === '/login' ||
    trimmed === '/setup'
  ) {
    return '/dashboard';
  }
  return trimmed;
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = sanitizeNextPath(searchParams.get('next'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        throw new Error(payload?.message ?? 'Invalid administrator credentials');
      }

      router.replace(nextPath);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center px-4 py-8 bg-background">
      <div className="w-full max-w-[380px] rounded-lg border border-border bg-card p-6 space-y-6">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <img
              src="/logos/kudi-icon.png"
              alt="Kudi"
              className="h-9 w-9 rounded-xl border border-border object-cover"
            />
            <div>
              <span className="font-mono text-[16px] font-bold tracking-tight text-foreground">Kudi</span>
              <span className="ml-1.5 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-mono text-muted-foreground">
                ops
              </span>
            </div>
          </div>
          <h1 className="text-[20px] font-semibold tracking-tight text-foreground pt-2">
            Sign in to Kudi Ops
          </h1>
          <p className="text-[13px] text-muted-foreground">
            Manage custody deposits, FX rates, payout rails, and KYC compliance.
          </p>
        </div>

        <form className="space-y-4" onSubmit={handleSubmit}>
          <div className="space-y-1.5">
            <label htmlFor="email" className="text-xs font-medium text-foreground">
              Email address
            </label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@kudi.app"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="password" className="text-xs font-medium text-foreground">
              Password
            </label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
          </div>

          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </p>
          )}

          <Button type="submit" loading={loading} className="w-full h-9">
            <span>Continue</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </form>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="grid min-h-screen place-items-center bg-background text-xs text-muted-foreground">Loading...</div>}>
      <LoginForm />
    </Suspense>
  );
}
