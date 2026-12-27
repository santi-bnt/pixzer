"use client";

import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { AppFooter } from "@/components/app-footer";
import { Brand } from "@/components/ui";
import { SignOutButton as AuthSignOutButton } from "@/features/auth/sign-out-button";
import {
  normalizePlayerView,
  playerViewStorageKey,
  subscribeControlPreferences,
} from "@/features/emulator/input-controls.mjs";
import type { ConsoleId } from "@/features/player/contracts";

const nav = [
  ["Overview", "/library", "⌂"],
  ["My library", "/library", "▣"],
  ["Add a game", "/upload", "＋"],
  ["Settings", "/settings", "⚙"],
] as const;

type Props = {
  children: ReactNode;
  active: string;
  email: string | null;
  playerViewScope?: { userId: string; consoleId: ConsoleId };
};

function readViewPreference(key: string | null): string {
  if (!key) return "full";
  try { return window.localStorage.getItem(key) ?? "full"; } catch { return "full"; }
}

export function AppShellClient({ children, active, email, playerViewScope }: Props) {
  const viewKey = playerViewScope
    ? playerViewStorageKey(playerViewScope.userId, playerViewScope.consoleId)
    : null;
  const storedView = useSyncExternalStore(
    subscribeControlPreferences,
    () => readViewPreference(viewKey),
    () => "full",
  );
  const soloView = Boolean(playerViewScope) && normalizePlayerView(storedView) === "solo";
  const immersiveGbView = playerViewScope?.consoleId === "gb";
  const immersiveView = soloView || immersiveGbView;

  return (
    <div className={`${immersiveView ? "h-[100dvh] overflow-hidden" : "min-h-screen"} bg-background text-text`} data-app-shell-view={immersiveGbView ? "immersive" : soloView ? "solo" : "full"}>
      <aside className="fixed inset-y-0 left-0 z-10 hidden w-64 flex-col border-r border-token bg-background-secondary px-5 py-6 lg:flex" style={immersiveView ? { display: "none" } : undefined}>
        <a href="/library" aria-label="pixzer home"><Brand /></a>
        <div className="mt-12 px-3 text-[10px] font-bold uppercase tracking-[.2em] text-subtle">Workspace</div>
        <nav className="mt-3 space-y-1">
          {nav.map(([label, href, icon]) => <a key={label} href={href} className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm transition ${active === label ? "bg-accent/10 font-semibold text-accent" : "text-muted hover:bg-surface-soft hover:text-text"}`}><span className="w-5 text-center text-lg">{icon}</span>{label}</a>)}
        </nav>
        <div className="mt-auto rounded-2xl border border-accent/20 bg-accent/5 p-4">
          <div className="text-xs font-semibold text-accent">A little space to play</div>
          <p className="mt-2 text-xs leading-5 text-muted">Your private library is linked to this account. Private uploads are available after storage setup is complete.</p>
        </div>
        <div className="mt-5 flex items-center gap-3 border-t border-token pt-5">
          <span className="grid size-9 place-items-center rounded-full bg-surface-raised text-sm">{email?.slice(0, 1).toUpperCase() ?? "PA"}</span>
          <div><div className="max-w-36 truncate text-xs font-semibold">{email ?? "pixzer account"}</div><div className="text-[11px] text-muted">Signed in</div></div>
          <div className="ml-auto"><AuthSignOutButton /></div>
        </div>
      </aside>
      <div className={`${immersiveView ? "h-full w-full" : "pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0 lg:pl-64"}`}>
        <header className={`${immersiveView ? "hidden" : ""} flex h-16 items-center justify-between border-b border-token px-5 sm:px-8`}>
          <div className="lg:hidden"><a href="/library"><Brand /></a></div>
          <div className="hidden text-sm text-muted lg:block">Your games, close at hand.</div>
          <div className="flex items-center gap-3">
            <span className="max-w-36 truncate text-xs text-muted sm:hidden">{email}</span>
            <AuthSignOutButton />
            <span className="hidden rounded-lg border border-token px-3 py-2 text-xs text-muted sm:inline-flex">Private library</span>
            <a href="/settings" className="grid size-9 place-items-center rounded-full border border-token text-sm" aria-label="Settings">⚙</a>
          </div>
        </header>
        <main className={`${immersiveView ? "h-full w-full overflow-hidden p-0" : "mx-auto max-w-7xl px-5 py-8 sm:px-8 sm:py-10"}`}>
          {playerViewScope
            ? <div className="player-page-content" data-player-page-mode={immersiveGbView ? "immersive" : soloView ? "solo" : "full"}>{children}</div>
            : children}
        </main>
        <div className={immersiveView ? "hidden" : ""}><AppFooter /></div>
      </div>
      <nav className={`${soloView || playerViewScope ? "hidden" : ""} fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-token bg-background-secondary/95 px-2 pb-[max(.5rem,env(safe-area-inset-bottom))] pt-2 backdrop-blur lg:hidden`}>
        {nav.slice(0, 4).map(([label, href, icon]) => <a key={label} href={href} className="flex min-w-16 flex-col items-center gap-1 rounded-lg px-2 py-1 text-[10px] text-muted"><span className="text-lg">{icon}</span>{label}</a>)}
      </nav>
    </div>
  );
}
