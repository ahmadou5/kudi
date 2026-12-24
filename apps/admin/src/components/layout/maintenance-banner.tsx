'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { loadMaintenanceConfig } from '@/lib/admin-data';

export function MaintenanceBanner() {
  const pathname = usePathname();
  const [maintenance, setMaintenance] = useState<{
    enabled: boolean;
    message: string;
    estimatedMinutes: number | null;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const check = () => {
      loadMaintenanceConfig()
        .then((cfg) => {
          if (active && cfg) {
            setMaintenance({
              enabled: Boolean(cfg.enabled),
              message: cfg.message || '',
              estimatedMinutes:
                typeof cfg.estimatedMinutes === 'number' ? cfg.estimatedMinutes : null,
            });
          }
        })
        .catch(() => {});
    };
    check();
    const interval = setInterval(check, 30_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [pathname]);

  if (!maintenance?.enabled) return null;

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-destructive/35 bg-destructive/15 px-4 py-2 text-xs font-medium text-red-800 dark:text-destructive md:px-10"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">
          <strong>Maintenance Mode Active:</strong> Customer mobile apps are locked for upgrades.
          {maintenance.estimatedMinutes ? ` (Est. ${maintenance.estimatedMinutes}m)` : ''}
        </span>
      </div>
      <Link
        href="/settings?tab=general"
        className="font-mono text-[11px] font-bold underline underline-offset-2 hover:opacity-80 shrink-0"
      >
        Manage in Settings →
      </Link>
    </div>
  );
}
