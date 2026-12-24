import type { ReactNode } from 'react';
import { Sidebar } from '@/components/layout/sidebar';
import { MaintenanceBanner } from '@/components/layout/maintenance-banner';

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-sidebar text-foreground lg:flex">
      <Sidebar />
      {/* Inset rounded content canvas with slim global maintenance alert banner */}
      <div className="flex min-h-screen min-w-0 flex-1 flex-col lg:pt-2 lg:pr-2">
        <div className="flex flex-1 flex-col overflow-hidden bg-background lg:rounded-tl-xl lg:border-l lg:border-t lg:border-border">
          <MaintenanceBanner />
          <main className="flex-1 px-4 py-6 md:px-10 md:py-8">
            <div className="mx-auto w-full max-w-[1160px]">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
