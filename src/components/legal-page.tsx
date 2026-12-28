import Link from "next/link";
import type { ReactNode } from "react";
import { AppFooter } from "@/components/app-footer";
import { Brand } from "@/components/ui";

export function LegalPage({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5 sm:px-8">
        <Link href="/" aria-label="pixzer home">
          <Brand />
        </Link>
        <Link className="quiet-link text-sm" href="/">
          Back to pixzer
        </Link>
      </header>
      <main className="mx-auto max-w-3xl px-5 pb-12 pt-8 sm:px-8 sm:pt-12">
        <div className="mb-8 rounded-2xl border border-accent/30 bg-accent/5 p-4 text-sm leading-6">
          <p className="font-semibold text-accent">Draft — not ready for OAuth publication</p>
          <p className="mt-1 text-muted">
            The project operator must confirm and add their legal identity,
            privacy contact, and applicable legal terms before these pages are
            submitted for production OAuth verification. No legal identity or
            contact details have been supplied, so none are inferred here.
          </p>
        </div>
        <p className="text-xs font-bold uppercase tracking-[.2em] text-accent">
          pixzer · Updated November 26, 2026
        </p>
        <h1 className="mt-3 text-4xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-4 text-base leading-7 text-muted">{description}</p>
        <div className="mt-8 space-y-8">{children}</div>
      </main>
      <AppFooter />
    </div>
  );
}

export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-2 space-y-3 text-sm leading-6 text-muted">{children}</div>
    </section>
  );
}
