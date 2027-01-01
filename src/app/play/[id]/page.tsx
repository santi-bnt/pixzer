import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Notice } from "@/components/ui";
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
      <ConsolePlayer
        playerOrigin={process.env.PIXZER_EMULATOR_PLAYER_ORIGIN ?? ""}
        sameBoyPlayerOrigin={process.env.PIXZER_SAMEBOY_PLAYER_ORIGIN ?? ""}
        gameId={game.id}
        userId={user.id}
        consoleId={game.console}
        title={game.title}
        fileName={game.fileName}
        sizeBytes={game.sizeBytes}
        coverImageId={game.coverImageId}
        engine={process.env.PIXZER_GB_ENGINE === "sameboy-direct" ? "sameboy-direct" : "emulatorjs"}
        sameBoyDiagnosticsAllowed={process.env.VERCEL_ENV === "preview"}
      />
    </AppShell>
  );
}
