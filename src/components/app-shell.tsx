import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AppShellClient } from "@/components/app-shell-client";
import type { ConsoleId } from "@/features/player/contracts";
import { getAuthorizedUser } from "@/lib/supabase/user";

export async function AppShell({
  children,
  active = "Overview",
  playerViewScope,
}: {
  children: ReactNode;
  active?: string;
  playerViewScope?: { userId: string; consoleId: ConsoleId };
}) {
  const user = await getAuthorizedUser();
  if (!user) {
    const requestHeaders = await headers();
    const pathname = requestHeaders.get("x-pocketarcade-pathname");
    const next =
      pathname?.startsWith("/") && !pathname.startsWith("//")
        ? pathname
        : "/library";
    redirect(`/login?next=${encodeURIComponent(next)}`);
  }

  return (
    <AppShellClient
      active={active}
      email={user.email ?? null}
      playerViewScope={playerViewScope}
    >
      {children}
    </AppShellClient>
  );
}
