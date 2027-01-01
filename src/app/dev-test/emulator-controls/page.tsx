import { notFound } from "next/navigation";
import { AppShellClient } from "@/components/app-shell-client";
import { ConsolePlayer } from "@/features/emulator/console-player";

export const dynamic = "force-dynamic";

/** Local-only UI test route. It has no Auth/DB access and is not served outside opted-in dev. */
export default async function EmulatorControlsTestPage({
  searchParams,
}: {
  searchParams: Promise<{ console?: string }>;
}) {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.PIXZER_EMULATOR_TEST_UI !== "1"
  ) {
    notFound();
  }

  const { console: requestedConsole } = await searchParams;
  const supportedConsoles = ["gb", "gbc", "gba", "nds", "n64"] as const;
  const consoleId = supportedConsoles.find((consoleName) => consoleName === requestedConsole) ?? "gb";
  const fixtures = {
    gb: { gameId: "local-controls-fixture", title: "2048", fileName: "gb-2048.gb", sizeBytes: 32768 },
    gbc: { gameId: "local-controls-fixture-gbc", title: "GBHack controls fixture", fileName: "gbc-gbhack.gbc", sizeBytes: 262144 },
    gba: { gameId: "local-controls-fixture-gba", title: "Arkanoid controls fixture", fileName: "gba-rkanoid.gba", sizeBytes: 183248 },
    nds: { gameId: "local-controls-fixture-nds", title: "Pong DS controls fixture", fileName: "nds-pongds.nds", sizeBytes: 403520 },
    n64: { gameId: "local-controls-fixture-n64", title: "Pip's Pong input check", fileName: "n64-pips-pong.z64", sizeBytes: 1_310_720 },
  } satisfies Record<(typeof supportedConsoles)[number], { gameId: string; title: string; fileName: string; sizeBytes: number }>;
  const fixture = fixtures[consoleId];

  return (
    <AppShellClient
      active="My library"
      email="local-controls-test@example.invalid"
      playerViewScope={{ userId: "local-controls-test-user", consoleId }}
    >
      <h1 className="player-page-chrome mb-4 text-lg font-semibold">{fixture.title}</h1>
      <ConsolePlayer
        playerOrigin={process.env.PIXZER_EMULATOR_PLAYER_ORIGIN ?? "http://127.0.0.1:3201"}
        sameBoyPlayerOrigin={process.env.PIXZER_SAMEBOY_PLAYER_ORIGIN ?? ""}
        gameId={fixture.gameId}
        userId="local-controls-test-user"
        consoleId={consoleId}
        title={fixture.title}
        fileName={fixture.fileName}
        sizeBytes={fixture.sizeBytes}
        coverImageId={null}
        engine={process.env.PIXZER_GB_ENGINE === "sameboy-direct" ? "sameboy-direct" : "emulatorjs"}
      />
    </AppShellClient>
  );
}
