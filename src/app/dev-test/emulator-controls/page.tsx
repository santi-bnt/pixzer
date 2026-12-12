import { notFound } from "next/navigation";
import { ConsolePlayer } from "@/features/emulator/console-player";

export const dynamic = "force-dynamic";

/** Local-only UI test route. It has no Auth/DB access and is not served outside opted-in dev. */
export default function EmulatorControlsTestPage() {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.PIXZER_EMULATOR_TEST_UI !== "1"
  ) {
    notFound();
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-6xl p-3 sm:p-6">
      <h1 className="mb-4 text-lg font-semibold">Local emulator controls check</h1>
      <ConsolePlayer
        playerOrigin="http://127.0.0.1:3201"
        gameId="local-controls-fixture"
        userId="local-controls-test-user"
        consoleId="gb"
        title="2048 controls fixture"
        fileName="gb-2048.gb"
        sizeBytes={32768}
      />
    </main>
  );
}
