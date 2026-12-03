'use client';

import React, { useState, useEffect } from 'react';
import { loadNotifications, AdminNotification } from '@/lib/admin-data';
import { SESSION_COOKIE } from '@/lib/session';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState } from '@/components/ui/empty-state';
import { PageHeader } from '@/components/ui/skeleton';
import { PageReveal, StaggerItem, RelativeTime } from '@/components/motion/primitives';
import { Megaphone, Send, CheckCircle2, AlertCircle, Smartphone, Mail, Bell, Link2 } from 'lucide-react';

function getAuthToken(): string | null {
  if (typeof document !== 'undefined') {
    const match = document.cookie.match(new RegExp('(^| )' + SESSION_COOKIE + '=([^;]+)'));
    return match ? decodeURIComponent(match[2]) : null;
  }
  return null;
}

const AUDIENCE_LABELS: Record<'ALL' | 'TIER_2' | 'ACTIVE_DEPOSITORS', string> = {
  ALL: 'All Active Customers',
  TIER_2: 'Tier 2 KYC Verified Only',
  ACTIVE_DEPOSITORS: 'Active Depositors',
};

const ROUTE_PRESETS: Array<{ label: string; value: string }> = [
  { label: 'None (Open App)', value: '' },
  { label: 'Recent Activity (/(tabs)/history)', value: '/(tabs)/history' },
  { label: 'Notifications (/notifications)', value: '/notifications' },
  { label: 'Deposit (/(tabs)/deposit)', value: '/(tabs)/deposit' },
  { label: 'Insights (/(tabs)/insights)', value: '/(tabs)/insights' },
  { label: 'Settings (/settings)', value: '/settings' },
  { label: 'Referral (/referral)', value: '/referral' },
  { label: 'Custom...', value: '__CUSTOM__' },
];

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [audience, setAudience] = useState<'ALL' | 'TIER_2' | 'ACTIVE_DEPOSITORS'>('ALL');
  const [channel, setChannel] = useState<'PUSH' | 'EMAIL' | 'IN_APP'>('PUSH');
  const [routePreset, setRoutePreset] = useState<string>('');
  const [customRoute, setCustomRoute] = useState<string>('');
  const [sending, setSending] = useState(false);
  const [sentSuccess, setSentSuccess] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const selectedRoute = routePreset === '__CUSTOM__' ? customRoute.trim() : routePreset;

  useEffect(() => {
    loadNotifications().then(setNotifications);
  }, []);

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();
    if (!trimmedTitle || !trimmedBody) return;

    setSending(true);
    setError(null);
    setNotice(null);

    try {
      const token = getAuthToken();
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          title: trimmedTitle,
          body: trimmedBody,
          audience,
          channel,
          route: selectedRoute || undefined,
        }),
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok || payload?.success === false) {
        const message =
          payload?.error?.message ||
          payload?.message ||
          `Broadcast failed with HTTP ${res.status}`;
        setError(message);
        return;
      }

      const record = (payload?.data ?? payload) as AdminNotification;
      setNotifications((prev) => [
        { ...record, route: record.route ?? (selectedRoute || null) },
        ...prev,
      ]);
      setTitle('');
      setBody('');
      setRoutePreset('');
      setCustomRoute('');
      setSentSuccess(true);
      setTimeout(() => setSentSuccess(false), 1200);

      const targeted = record.targetedUsers ?? record.deliveredCount ?? 0;
      const pushSent = record.pushSent ?? 0;
      const delivered = record.deliveredCount ?? 0;

      if (record.channel === 'PUSH') {
        setNotice(
          `Broadcast sent to ${targeted.toLocaleString()} targeted users (${pushSent.toLocaleString()} Expo push delivered).`
        );
      } else {
        setNotice(
          `Broadcast delivered to ${delivered.toLocaleString()} of ${targeted.toLocaleString()} targeted users via ${record.channel}.`
        );
      }
      setTimeout(() => setNotice(null), 6000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error sending broadcast');
    } finally {
      setSending(false);
    }
  };

  const previewTitle = title.trim() || 'Monad Metropolis AUSD Deposit Live';
  const previewBody =
    body.trim() ||
    'Deposit Agora AUSD on Monad Testnet and enjoy sub-second off-ramping into your Naira account.';

  return (
    <PageReveal className="space-y-6 pb-12 min-w-0">
      <PageHeader
        title="Broadcast Alerts"
        subtitle="Dispatch Expo push notifications, in-app banners, and transactional emails to customer segments."
      />

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium flex items-center gap-2 animate-fade-in">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-red-700 dark:text-destructive font-medium flex items-center gap-2 animate-fade-in">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Composer + Live Push-Notification Preview */}
      <StaggerItem index={0}>
        <div className="grid gap-5 lg:grid-cols-12">
          <Card
            className="lg:col-span-7 min-w-0"
            title="Compose Global Broadcast"
            subtitle="Target all active wallet holders or specific KYC tiers"
          >
            <form onSubmit={handleSendBroadcast} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="broadcast-title"
                  className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                >
                  Notification Title
                </label>
                <Input
                  id="broadcast-title"
                  placeholder="e.g., Monad Metropolis AUSD Deposit Live"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="broadcast-audience"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                  >
                    Target Audience
                  </label>
                  <select
                    id="broadcast-audience"
                    value={audience}
                    onChange={(e) => setAudience(e.target.value as 'ALL' | 'TIER_2' | 'ACTIVE_DEPOSITORS')}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="ALL">All Active Customers</option>
                    <option value="TIER_2">Tier 2 KYC Verified Only</option>
                    <option value="ACTIVE_DEPOSITORS">Active Depositors</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="broadcast-channel"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                  >
                    Channel
                  </label>
                  <select
                    id="broadcast-channel"
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as 'PUSH' | 'EMAIL' | 'IN_APP')}
                    className="w-full h-9 rounded-md border border-input bg-background px-3 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="PUSH">Expo Push Notification</option>
                    <option value="IN_APP">In-App Banner</option>
                    <option value="EMAIL">Transactional Email</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="broadcast-body"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                  >
                    Message Body
                  </label>
                  <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                    {body.length} chars
                  </span>
                </div>
                <textarea
                  id="broadcast-body"
                  rows={3}
                  placeholder="Enter message text that will display on the user's mobile lock screen..."
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="w-full rounded-md border border-input bg-background p-3 font-mono text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  required
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="broadcast-route"
                    className="text-[11px] font-mono uppercase tracking-wider text-muted-foreground block"
                  >
                    Tap Action / Deep-Link Route <span className="normal-case opacity-75">(Optional)</span>
                  </label>
                  {selectedRoute && (
                    <span className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                      → {selectedRoute}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Target deep-link route presets">
                  {ROUTE_PRESETS.map((preset) => {
                    const active = routePreset === preset.value;
                    return (
                      <button
                        key={preset.value || 'none'}
                        type="button"
                        onClick={() => setRoutePreset(preset.value)}
                        className={`rounded-md border px-2.5 py-1 font-mono text-[10.5px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                          active
                            ? 'border-emerald-500/50 bg-emerald-500/12 text-emerald-700 dark:text-emerald-400 font-bold'
                            : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted/70'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                {routePreset === '__CUSTOM__' && (
                  <Input
                    id="broadcast-route"
                    placeholder="e.g., /settings/rates or /(tabs)/history"
                    value={customRoute}
                    onChange={(e) => setCustomRoute(e.target.value)}
                    className="font-mono text-xs"
                  />
                )}
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  variant="primary"
                  loading={sending}
                  success={sentSuccess}
                  successLabel="Broadcast Sent"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Send Broadcast Alert</span>
                </Button>
              </div>
            </form>
          </Card>

          {/* Live Push-Notification Preview */}
          <Card
            className="lg:col-span-5 flex flex-col justify-between min-w-0"
            title="Live Delivery Preview"
            subtitle={`Simulated ${channel === 'PUSH' ? 'iOS / Android lock screen' : channel === 'IN_APP' ? 'Kudi wallet banner' : 'email header'}`}
            headerAction={
              <Badge variant="outline">
                {channel === 'PUSH' ? (
                  <span className="inline-flex items-center gap-1">
                    <Smartphone className="h-3 w-3" /> PUSH
                  </span>
                ) : channel === 'IN_APP' ? (
                  <span className="inline-flex items-center gap-1">
                    <Bell className="h-3 w-3" /> IN-APP
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Mail className="h-3 w-3" /> EMAIL
                  </span>
                )}
              </Badge>
            }
          >
            <div className="flex-1 flex flex-col justify-between gap-4">
              {/* Mock notification bubble */}
              <div className="rounded-xl border border-border bg-background p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <img
                      src="/logos/kudi-icon.png"
                      alt="Kudi"
                      className="h-5 w-5 rounded-md object-cover shrink-0"
                    />
                    <span className="font-mono text-[11px] font-bold text-foreground">
                      Kudi Wallet
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-muted-foreground">now</span>
                </div>
                <p className="font-mono text-[12.5px] font-bold text-foreground leading-snug break-words">
                  {previewTitle}
                </p>
                <p className="text-[11.5px] text-muted-foreground leading-relaxed break-words">
                  {previewBody}
                </p>
                {selectedRoute && (
                  <div className="pt-1">
                    <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                      <Link2 className="h-2.5 w-2.5 shrink-0" />
                      <span>Tap → {selectedRoute}</span>
                    </span>
                  </div>
                )}
              </div>

              <div className="border-t border-border pt-3 flex items-center justify-between text-[11px] font-mono text-muted-foreground">
                <span>Segment: {AUDIENCE_LABELS[audience]}</span>
                <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                  {title.trim() || body.trim() ? 'Live draft' : 'Sample preview'}
                </span>
              </div>
            </div>
          </Card>
        </div>
      </StaggerItem>

      {/* Broadcast History Table */}
      <StaggerItem index={1}>
        <Card
          noPadding
          className="overflow-hidden"
          title="Past Broadcast Dispatches"
          subtitle="Audit trail of sent announcements and delivery rates"
        >
          {notifications.length === 0 ? (
            <EmptyState
              icon={Megaphone}
              title="No broadcasts dispatched yet"
              description="Compose an announcement above to notify active wallet holders via Expo Push, In-App banner, or Email."
              action={
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => document.getElementById('broadcast-title')?.focus()}
                >
                  Compose first broadcast
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-[12px]">
                <thead className="sticky top-0 z-10 border-b border-border bg-muted/50 font-mono text-[10.5px] font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-5 py-2.5">Title &amp; Message</th>
                    <th className="px-3 py-2.5 text-center">Audience</th>
                    <th className="px-3 py-2.5 text-center">Channel</th>
                    <th className="px-3 py-2.5 text-center">Delivered</th>
                    <th className="px-5 py-2.5 text-right">Sent At</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {notifications.map((n) => (
                    <tr
                      key={n.id}
                      className="border-l-2 border-l-transparent hover:border-l-emerald-500 hover:bg-muted/35 transition-colors"
                    >
                      <td className="px-5 py-3.5 max-w-md">
                        <div className="font-bold text-foreground">{n.title}</div>
                        <div className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                          {n.body}
                        </div>
                        {n.route && (
                          <div className="mt-1.5">
                            <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                              <span>→ {n.route}</span>
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-3.5 text-center whitespace-nowrap">
                        <Badge variant="outline">{n.audience}</Badge>
                      </td>
                      <td className="px-3 py-3.5 text-center font-mono text-[11px] text-muted-foreground whitespace-nowrap">
                        {n.channel}
                      </td>
                      <td className="px-3 py-3.5 text-center font-mono text-emerald-700 dark:text-emerald-400 font-bold whitespace-nowrap tabular-nums">
                        {n.channel === 'PUSH' ? (
                          <div>
                            <div>{(n.pushSent ?? n.deliveredCount).toLocaleString()} push</div>
                            {typeof n.targetedUsers === 'number' && (
                              <div className="text-[10px] font-normal text-muted-foreground">
                                {n.targetedUsers.toLocaleString()} targeted
                              </div>
                            )}
                          </div>
                        ) : (
                          `${n.deliveredCount.toLocaleString()} users`
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right font-mono text-muted-foreground text-[11px] whitespace-nowrap">
                        <RelativeTime value={n.sentAt} showAbsolute />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </StaggerItem>
    </PageReveal>
  );
}
