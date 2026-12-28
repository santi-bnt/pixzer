# Manual authenticated GB 2048 check

## User-reported result — 2026-12-13

The user reported completing all six interactive steps in Microsoft Edge: sign
in, open the existing 2048 entry from My Library, verify it displays, use
keyboard and mouse controls, save and restore a state, then stop/reopen and
recover the saved game. This is a **manual functional result reported by the
user**. No browser trace, network capture, byte count, hash, IndexedDB export,
or automated authenticated run was collected by the development tools. Do not
upgrade this record into automated or independently observed evidence.

This procedure validates the real local path from an invited pixzer account and
its existing Google Drive library record to the isolated player. It does not
create, upload, rename, or delete a game. Keep the browser session in the normal
browser; do not export HAR files, copy cookies, or share DevTools screenshots
that contain account information.

## Local setup in Microsoft Edge

For a later restart, use two PowerShell terminals in the repository. The app
loads the already-configured `.env.local`; these commands set only local,
non-secret origins:

```powershell
# Terminal 1: pixzer app
$env:NEXT_PUBLIC_SITE_URL = "http://localhost:3000"
$env:PIXZER_EMULATOR_PLAYER_ORIGIN = "http://127.0.0.1:3001"
npm run dev -- --hostname localhost --port 3000

# Terminal 2: isolated player origin
$env:PIXZER_PLAYER_PORT = "3001"
$env:PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS = "http://localhost:3000"
node player-origin/dev-server.mjs
```

1. Start the app in development using the already-configured test-project
   environment. Do not substitute production credentials. Start the separate
   player origin on port 3001, with
   `PIXZER_EMULATOR_PLAYER_ORIGIN=http://127.0.0.1:3001` and an allowed parent
   origin matching the exact app origin below.
2. In Edge, open `http://localhost:3000/login` and keep that hostname for the
   whole test. Confirm that `http://127.0.0.1:3001/player-frame.html` loads and
   that its `frame-ancestors` policy allows only `http://localhost:3000` for
   this local run.
3. Open DevTools with **Ctrl+Shift+I**. In Console, filter for
   `[pixzer-player-diagnostic]`. These development-only events record stages,
   elapsed time, HTTP status, byte counts and integrity booleans; they do not
   include credentials or ROM bytes. Do not copy cookies, headers, full URLs,
   or account identifiers. Record only the stage and pass/fail result.

## Test steps

1. Open `/login` in the normal browser and sign in manually with the invited
   local/test account. Never enter a password in a test script or chat.
2. Open **My Library** and select the existing Game Boy **2048** record. Do not
   select **Add a game** or create another copy.
3. Choose **Play**. In the filtered Console, confirm the sequence reaches
   `authenticated-download-complete`, `rom-sha256-computed`,
   `iframe-handshake-received`, `rom-blob-accepted`, and `core-game-started`.
   In DevTools Network, inspect only the request status and response byte count for the
   authenticated game download; do not reveal or copy request headers/cookies.
   Confirm the diagnostic's `receivedBytes` matches `expectedBytes` and the
   integrity booleans are true. A failure, missing stage, or incomplete stream
   is a failed test.
4. Check that the complete 160:144 display is visible. Click the display once
   to give the emulator focus, then press **Start** and use the arrow keys. In
   2048, verify that the board changes after moves. Click the visible D-pad and
   A/B controls too; in the browser harness they must deliver distinct press
   and release values to the Game Boy core. The 2048 fixture does not assign
   gameplay meaning to every Game Boy button.
5. Choose **Save state** and wait for pixzer's local-save confirmation. In
   Edge DevTools, open Application > IndexedDB > `pixzer-offline` and check that a
   save head and save version were stored for the selected game. Do not export
   these records or share identifying values.
6. Leave the player using **Stop** or return to My Library, then open the same
   existing 2048 record again. Wait for the authenticated download and emulator
   launch. Confirm the saved board state returns; a toast alone is not proof.
7. Record only pass/fail, browser/version, HTTP status, byte count, integrity
   pass/fail, whether the board changed, whether IndexedDB contains the save,
   and whether the same board returned. Do not record email, user ID, tokens,
   cookie values, or private Drive metadata.

## Result record

No authenticated browser session was exercised by the local automated control
test. Fill this record only after completing the steps above:

| Check | Result | Safe evidence |
| --- | --- | --- |
| Invited-account sign-in | Passed (user-reported manual run) | User reported entering My Library in Edge; no trace collected |
| Existing 2048 download and display | Passed (user-reported manual run) | User reported opening the existing library item; no HTTP status/byte count collected |
| SHA-256/integrity | Not separately evidenced | No hash or integrity diagnostic was collected for that session |
| Core launch and controls | Passed (user-reported manual run) | User reported keyboard and mouse controls; no automated input trace collected |
| Local save and restore | Passed (user-reported manual run) | User reported saving/restoring and recovering after reopen; no IndexedDB evidence collected |
