'use client';

import * as React from 'react';
import { KudiLogoPatternBackground } from '@/components/kudi-logo-pattern';
import { SiteFooter, SiteHeader } from '@/components/site-chrome';

export interface LegalSection {
  id: string;
  title: string;
  paragraphs: string[];
  bullets?: string[];
}

export function LegalPageShell({
  eyebrow,
  title,
  lastUpdated,
  intro,
  sections,
}: {
  eyebrow: string;
  title: string;
  lastUpdated: string;
  intro: string;
  sections: LegalSection[];
}) {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <SiteHeader />

      <main className="flex-1">
        {/* Header */}
        <section className="relative overflow-hidden border-b border-border py-14 sm:py-20">
          <KudiLogoPatternBackground variant="hero" />
          <div className="relative z-10 mx-auto max-w-6xl px-5 sm:px-8 space-y-4">
            <p className="text-[11px] uppercase tracking-widest text-success font-bold">
              {eyebrow}
            </p>
            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold tracking-[-0.025em] text-foreground">
              {title}
            </h1>
            <p className="text-xs text-muted-foreground">Last updated: {lastUpdated}</p>
            <p className="max-w-3xl text-xs sm:text-sm text-muted-foreground leading-relaxed pt-2">
              {intro}
            </p>
          </div>
        </section>

        {/* Body + Sticky Table of Contents */}
        <section className="py-12 sm:py-16">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="grid gap-10 lg:grid-cols-12 items-start">
              {/* Sticky TOC */}
              <aside className="hidden lg:block lg:col-span-4 sticky top-24">
                <div className="rounded-xl border border-border bg-surface p-5 space-y-3">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                    Contents
                  </p>
                  <nav aria-label="Document sections">
                    <ul className="space-y-2 text-xs">
                      {sections.map((s) => (
                        <li key={s.id}>
                          <a
                            href={`#${s.id}`}
                            className="text-muted-foreground hover:text-foreground transition-colors block py-0.5"
                          >
                            {s.title}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </nav>
                </div>
              </aside>

              {/* Legal Content */}
              <article className="lg:col-span-8 space-y-10">
                {sections.map((s) => (
                  <section
                    key={s.id}
                    id={s.id}
                    className="scroll-mt-24 space-y-3 pb-8 border-b border-border last:border-b-0"
                  >
                    <h2 className="text-lg sm:text-xl font-bold text-foreground">{s.title}</h2>
                    {s.paragraphs.map((p, idx) => (
                      <p
                        key={idx}
                        className="text-xs sm:text-[13px] text-muted-foreground leading-relaxed"
                      >
                        {p}
                      </p>
                    ))}
                    {s.bullets && s.bullets.length > 0 && (
                      <ul className="list-disc pl-5 space-y-1.5 text-xs sm:text-[13px] text-muted-foreground leading-relaxed">
                        {s.bullets.map((b, idx) => (
                          <li key={idx}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </section>
                ))}
              </article>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

