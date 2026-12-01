import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Button, Notice } from "@/components/ui";
import { NdsPlayer } from "@/features/emulator/nds-player";
import { getUserLibrary } from "@/lib/db/library";
import { getAuthorizedUser } from "@/lib/supabase/user";

export const dynamic = "force-dynamic";

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getAuthorizedUser();
  if (!user) {
    return (
      <AppShell active="My library">
        <Notice title="Sign in to play" body="A currently invited pixzer account is required to load a private game." />
      </AppShell>
    );
  }

  const library = await getUserLibrary(user.id);
  if (library.status !== "ready") {
    return <AppShell active="My library"><Notice title="The game could not be verified" body="pixzer could not confirm that this game belongs to the signed-in account. The player was not started." /></AppShell>;
  }
  const game = library.games.find((candidate) => candidate.id === id);
  if (!game) notFound();
  if (game.console !== "nds") {
    return <AppShell active="My library"><Notice title="This console is not validated yet" body="The Nintendo DS player is the only emulator currently under validation. This game remains stored and unchanged." /></AppShell>;
  }
  if (game.storageProvider !== "google_drive") {
    return <AppShell active="My library"><Notice title="This storage provider is not enabled for play" body="Only authenticated Google Drive downloads are currently connected to the Nintendo DS preview player." /></AppShell>;
  }

  return (
    <AppShell active="My library">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <a href="/library" className="text-xs text-muted">← My Library</a>
          <h1 className="mt-2 text-2xl font-semibold">Nintendo DS player</h1>
        </div>
        <Button href="/settings" variant="secondary">Controls & settings</Button>
      </div>
      <NdsPlayer playerOrigin={process.env.PIXZER_EMULATOR_PLAYER_ORIGIN ?? ""} gameId={game.id} userId={user.id} title={game.title} fileName={game.fileName} sizeBytes={game.sizeBytes} />
      <div className="mt-6">
        <Notice
          title="Nintendo DS preview · local saves only"
          body="The game runs in your browser after an authenticated, integrity-checked Drive download. Local save states belong to this account and device; pixzer does not upload or sync them. Do not close the tab while a save is being written."
        />
        <p className="mt-3 text-xs leading-5 text-subtle">
          Experimental preview runtime: <a className="underline" href="https://github.com/EmulatorJS/EmulatorJS/blob/main/LICENSE" rel="noreferrer" target="_blank">EmulatorJS GPL-3.0</a> and <a className="underline" href="https://docs.libretro.com/library/desmume_2015/" rel="noreferrer" target="_blank">DeSmuME 2015 GPLv2</a>. The pinned runtime currently loads from the EmulatorJS CDN; ROM bytes are not uploaded by pixzer, but CDN code runs in the isolated player frame. Review the <a className="underline" href="https://github.com/EmulatorJS/EmulatorJS" rel="noreferrer" target="_blank">EmulatorJS source</a> and <a className="underline" href="https://github.com/libretro/desmume2015" rel="noreferrer" target="_blank">DeSmuME 2015 source</a> before redistribution.
        </p>
      </div>
    </AppShell>
  );
}
