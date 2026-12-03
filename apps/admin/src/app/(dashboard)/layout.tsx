import type { ReactNode } from 'react';
import { Sidebar } from '@/components/layout/sidebar';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-sidebar text-foreground lg:flex">
      <Sidebar />
      {/* Expo.dev-style inset rounded content canvas (no topbar clutter) */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pt-2 lg:pr-2">
        <main className="flex-1 bg-background lg:rounded-tl-xl lg:border-l lg:border-t lg:border-border px-4 py-6 md:px-10 md:py-8">
          <div className="mx-auto w-full max-w-[1160px]">{children}</div>
        </main>
      </div>
    </div>
  );
}
