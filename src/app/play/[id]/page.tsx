import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Button, Notice } from "@/components/ui";
import { ConsolePlayer } from "@/features/emulator/console-player";
import { getUserLibrary } from "@/lib/db/library";
import { getAuthorizedUser } from "@/lib/supabase/user";

export const dynamic = "force-dynamic";

export default async function PlayerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const user = await getAuthorizedUser();
  if (!user) {
    return (
      <AppShell active="My library">
        <Notice
          title="Sign in to play"
          body="A currently invited pixzer account is required to load a private game."
        />
      </AppShell>
    );
  }

  const library = await getUserLibrary(user.id);
  if (library.status !== "ready") {
    return (
      <AppShell active="My library">
        <Notice
          title="The game could not be verified"
          body="pixzer could not confirm that this game belongs to the signed-in account. The player was not started."
        />
      </AppShell>
    );
  }
  const game = library.games.find((candidate) => candidate.id === id);
  if (!game) notFound();
  if (game.storageProvider !== "google_drive") {
    return (
      <AppShell active="My library">
        <Notice
          title="This storage provider is not enabled for play"
          body="Only authenticated Google Drive downloads are currently connected to the browser player."
        />
      </AppShell>
    );
  }

  return (
    <AppShell
      active="My library"
      playerViewScope={{ userId: user.id, consoleId: game.console }}
    >
      <div className="player-page-chrome mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <a href="/library" className="text-xs text-muted">
            ← My Library
          </a>
          <h1 className="mt-2 text-2xl font-semibold">pixzer player</h1>
        </div>
        <Button href="/settings" variant="secondary">
          Controls & settings
        </Button>
      </div>
      <ConsolePlayer
        playerOrigin={process.env.PIXZER_EMULATOR_PLAYER_ORIGIN ?? ""}
        gameId={game.id}
        userId={user.id}
        consoleId={game.console}
        title={game.title}
        fileName={game.fileName}
        sizeBytes={game.sizeBytes}
      />
      <div className="player-page-chrome mt-6">
        <Notice
          title="Browser player preview · local saves only"
          body="The game starts after an authenticated, integrity-checked Drive download. Save states and battery saves stay in this account's local device partition; pixzer does not upload or sync them. Do not close the tab while a save is being written."
        />
        <p className="mt-3 text-xs leading-5 text-subtle">
          Experimental runtime: pinned EmulatorJS cores are served from
          pixzer&apos;s separate player origin; no emulator code is requested
          from a CDN. The five console/core routes are configured, but each
          still needs real gameplay, input, audio, and save validation before it
          can be called supported. Review bundled notices and resolve license
          compatibility before redistribution.
        </p>
      </div>
    </AppShell>
  );
}
