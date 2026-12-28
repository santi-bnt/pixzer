import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";

const host = "127.0.0.1";
const port = Number(process.env.PIXZER_E2E_PARENT_PORT ?? 3100);
const fixtureDirectory = path.resolve(
  process.env.PIXZER_TEST_ROM_DIR ?? path.join(process.cwd(), ".test-roms"),
);
const fixtures = new Map([
  ["gb", "gb-2048.gb"],
  ["gbc", "gbc-gbhack.gbc"],
  ["gba", "gba-rkanoid.gba"],
  ["nds", "nds-pongds.nds"],
  ["n64", "n64-pips-pong.z64"],
]);
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>pixzer emulator E2E harness</title></head>
<body><main style="max-width:900px;margin:auto;padding:12px"><h1>Isolated player test harness</h1><p id="status" data-state="idle" role="status">Waiting</p><button id="start" type="button">Start fixture</button><button id="restore" type="button">Restore saved state</button><button id="interrupt" type="button">Simulate interrupted fixture download</button><iframe id="player" title="Isolated emulator" referrerpolicy="origin" src="http://127.0.0.1:${process.env.PIXZER_PLAYER_PORT ?? 3001}/player-frame.html" style="display:block;width:100%;max-width:900px;height:auto;border:0"></iframe></main>
<script>
(() => {
  const params = new URLSearchParams(location.search);
  const consoleId = params.get("console");
  const parentOrigin = location.origin;
  const frame = document.querySelector("#player");
  const screenRatios = { gb: "10 / 9", gbc: "10 / 9", gba: "3 / 2", nds: "2 / 3", n64: "4 / 3" };
  if (screenRatios[consoleId]) frame.style.aspectRatio = screenRatios[consoleId];
  const status = document.querySelector("#status");
  const events = [];
  let launchCount = 0;
  let frameReady = false;
  let launchPending = null;
  let nonce = "";
  const allowed = new Set(["gb", "gbc", "gba", "nds", "n64"]);
  if (!allowed.has(consoleId)) status.textContent = "Unknown console";
  window.__playerEvents = events;
  window.__playerLaunchCount = 0;
  window.__lastSaveLength = 0;

  function openDb() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open("pixzer-emulator-e2e", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("saves");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
  }
  async function saveState(value) {
    const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("saves", "readwrite");
      transaction.objectStore("saves").put(bytes, consoleId);
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
    db.close();
    window.__lastSaveLength = bytes.byteLength;
  }
  async function readState() {
    const db = await openDb();
    const result = await new Promise((resolve, reject) => {
      const transaction = db.transaction("saves", "readonly");
      const request = transaction.objectStore("saves").get(consoleId);
      request.onsuccess = () => resolve(request.result ?? null);
      request.onerror = () => reject(request.error);
    });
    db.close();
    return result;
  }
  function sendLaunch(payload) {
    nonce = crypto.randomUUID();
    const playerOrigin = new URL(frame.src).origin;
    launchCount += 1;
    window.__playerLaunchCount = launchCount;
    frame.contentWindow.postMessage({ type: "pixzer-launch", nonce, diagnosticsEnabled: true, ...payload }, playerOrigin);
    status.dataset.state = "loading";
    status.textContent = "Loading selected fixture";
  }
  window.__sendVirtualInput = (inputIndex, inputValue, playerIndexes = [0]) => {
    const playerOrigin = new URL(frame.src).origin;
    frame.contentWindow.postMessage({ type: "pixzer-input", nonce, inputIndex, inputValue, playerIndexes }, playerOrigin);
  };
  window.__sendPlayerCommand = (command) => {
    const playerOrigin = new URL(frame.src).origin;
    frame.contentWindow.postMessage({ type: "pixzer-command", nonce, command }, playerOrigin);
  };
  async function launch(restore) {
    if (!frameReady) {
      launchPending = restore;
      status.textContent = "Waiting for isolated player frame";
      return;
    }
    const filename = ${JSON.stringify(Object.fromEntries(fixtures))}[consoleId];
    if (!filename) throw new Error("No fixture is registered for this console");
    const response = await fetch("/fixture/" + encodeURIComponent(filename), { cache: "no-store" });
    if (!response.ok) throw new Error("The fixture download failed");
    const rom = await response.blob();
    const initialState = restore ? await readState() : null;
    if (restore && !initialState) throw new Error("No saved state exists for this console");
    sendLaunch({
      consoleId,
      core: ({ gb: "gambatte", gbc: "gambatte", gba: "mgba", nds: "desmume2015", n64: "mupen64plus_next" })[consoleId],
      controlScheme: ({ gb: "gb", gbc: "gb", gba: "gba", nds: "nds", n64: "n64" })[consoleId],
      title: "Licensed E2E fixture",
      rom,
      ...(initialState ? { initialState: new Blob([initialState]) } : {}),
    });
  }
  window.__launchOversizedFixture = () => {
    const oneMiB = new Uint8Array(1024 * 1024);
    const rom = new Blob(Array.from({ length: 257 }, () => oneMiB));
    sendLaunch({
      consoleId,
      core: ({ gb: "gambatte", gbc: "gambatte", gba: "mgba", nds: "desmume2015", n64: "mupen64plus_next" })[consoleId],
      controlScheme: ({ gb: "gb", gbc: "gb", gba: "gba", nds: "nds", n64: "n64" })[consoleId],
      title: "oversized test payload",
      rom,
    });
  };
  window.__launchFixture = launch;
  window.addEventListener("message", (event) => {
    if (event.source !== frame.contentWindow || event.origin !== new URL(frame.src).origin || !event.data || typeof event.data !== "object") return;
    const message = event.data;
    events.push({
      type: message.type,
      status: message.status,
      code: message.code,
      bytes: message.bytes,
      errorCode: message.errorCode,
      nonceMatches: message.nonce === nonce,
    });
    if (message.type === "frame-ready" && !frameReady) {
      frameReady = true;
      if (launchPending !== null) {
        const restore = launchPending;
        launchPending = null;
        void launch(restore).catch(showFailure);
      }
      return;
    }
    if (message.nonce !== nonce) return;
    if (message.type === "key-input") {
      const maps = {
        gb: { ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, KeyZ: 8, KeyX: 0, ShiftLeft: 2, ShiftRight: 2, Enter: 3 },
        gbc: { ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, KeyZ: 8, KeyX: 0, ShiftLeft: 2, ShiftRight: 2, Enter: 3 },
        gba: { ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, KeyZ: 8, KeyX: 0, KeyA: 10, KeyS: 11, ShiftLeft: 2, Enter: 3 },
        nds: { ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, KeyZ: 8, KeyX: 0, KeyA: 9, KeyS: 1, KeyQ: 10, KeyW: 11, ShiftLeft: 2, Enter: 3 },
        n64: { ArrowUp: 4, ArrowDown: 5, ArrowLeft: 6, ArrowRight: 7, KeyZ: 0, KeyX: 1, KeyQ: 10, KeyE: 11, ShiftLeft: 12, KeyD: 16, KeyA: 17, KeyS: 18, KeyW: 19, KeyT: 19, KeyG: 18, Numpad6: 20, Numpad4: 21, Numpad2: 22, Numpad8: 23, Enter: 3 },
      };
      const inputIndex = maps[consoleId]?.[message.code];
      if (Number.isInteger(inputIndex)) {
        const playerIndexes = consoleId === "n64" ? [1, 2] : [0];
        window.__sendVirtualInput(inputIndex, message.pressed ? 1 : 0, playerIndexes);
      }
      return;
    }
    if (message.type === "status") {
      status.dataset.state = message.status;
      status.textContent = message.status === "ready" ? "Game started" : message.status === "error" ? "Player failed" : "Player loading";
    }
    if (message.type === "save-state" && message.payload instanceof Uint8Array) {
      status.dataset.state = "saving";
      void saveState(message.payload).then(() => {
        status.dataset.state = "saved";
        status.textContent = "State saved locally in the test harness";
      }).catch(showFailure);
    }
  });
  function showFailure(error) {
    status.dataset.state = "error";
    status.textContent = error instanceof Error ? error.message : "Fixture test failed";
  }
  document.querySelector("#start").addEventListener("click", () => void launch(false).catch(showFailure));
  document.querySelector("#restore").addEventListener("click", () => void launch(true).catch(showFailure));
  document.querySelector("#interrupt").addEventListener("click", async () => {
    const controller = new AbortController();
    try {
      const response = await fetch("/interrupted", { signal: controller.signal, cache: "no-store" });
      await response.blob();
      status.dataset.state = "error";
      status.textContent = "Interrupted fixture download unexpectedly completed";
    } catch {
      status.dataset.state = "error";
      status.textContent = "Interrupted fixture download was rejected";
    }
  });
})();
</script></body></html>`;

const server = createServer(async (request, response) => {
  const requestUrl = new URL(request.url ?? "/", `http://${host}:${port}`);
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  if (requestUrl.pathname === "/" || requestUrl.pathname === "/index.html") {
    response.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    response.end(request.method === "HEAD" ? undefined : html);
    return;
  }
  if (requestUrl.pathname === "/interrupted") {
    response.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": "1048576",
      "Cache-Control": "no-store",
    });
    response.write(Buffer.alloc(8192));
    setTimeout(() => response.destroy(), 50);
    return;
  }
  const requestedFile = decodeURIComponent(
    requestUrl.pathname.slice("/fixture/".length),
  );
  if (
    !requestUrl.pathname.startsWith("/fixture/") ||
    ![...fixtures.values()].includes(requestedFile)
  ) {
    response.writeHead(404).end();
    return;
  }
  const filePath = path.join(fixtureDirectory, requestedFile);
  try {
    const fileStat = await stat(filePath);
    response.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Length": fileStat.size,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (request.method === "HEAD") response.end();
    else createReadStream(filePath).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
});

server.listen(port, host, () =>
  process.stdout.write(`emulator E2E parent at http://${host}:${port}\n`),
);
