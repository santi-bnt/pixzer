import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "public");
const host = "127.0.0.1";
const port = Number(process.env.PIXZER_PLAYER_PORT ?? 3001);
const mime = new Map([
  [".html", "text/html; charset=utf-8"], [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"], [".mjs", "text/javascript; charset=utf-8"], [".json", "application/json; charset=utf-8"],
  [".data", "application/octet-stream"], [".wasm", "application/wasm"], [".txt", "text/plain; charset=utf-8"],
]);

function allowedParents() {
  const configured = process.env.PIXZER_EMULATOR_ALLOWED_PARENT_ORIGINS ?? "http://localhost:3000 http://127.0.0.1:3000";
  return configured.split(/[\s,]+/).flatMap((value) => {
    try {
      const url = new URL(value);
      const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
      if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return [];
      return [url.origin];
    } catch {
      return [];
    }
  });
}

const csp = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'",
  `frame-ancestors 'self' ${allowedParents().join(" ")}`,
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:",
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self' data:",
  "media-src blob: data:", "connect-src 'self' blob:", "worker-src 'self' blob:", "object-src 'none'",
].join("; ");
const sameBoyCsp = [
  "default-src 'none'", "base-uri 'none'", "form-action 'none'",
  `frame-ancestors 'self' ${allowedParents().join(" ")}`,
  "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self'", "connect-src 'self' blob:",
  "media-src blob: data:", "worker-src 'self' blob:", "object-src 'none'",
].join("; ");

createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.writeHead(405, { Allow: "GET, HEAD" }).end();
    return;
  }
  let directSameBoyDocument = false;
  let target;
  try {
    const decoded = decodeURIComponent(new URL(request.url ?? "/", `http://${host}:${port}`).pathname);
    directSameBoyDocument = decoded === "/sameboy-frame.html";
    target = path.resolve(root, `.${decoded}`);
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const details = await stat(target);
    if (!details.isFile()) throw new Error("not-file");
    response.writeHead(200, {
      "Content-Type": mime.get(path.extname(target).toLowerCase()) ?? "application/octet-stream",
      "Content-Length": details.size,
      "Content-Security-Policy": directSameBoyDocument ? sameBoyCsp : csp,
      "Referrer-Policy": "strict-origin",
      "X-Content-Type-Options": "nosniff",
      "Permissions-Policy": "gamepad=(self), fullscreen=(self), screen-wake-lock=(self), camera=(), microphone=(), geolocation=()",
      "Cache-Control": target.endsWith(".html") ? "no-store" : "public, max-age=300",
    });
    if (request.method === "HEAD") response.end();
    else createReadStream(target).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, host, () => {
  process.stdout.write(`pixzer local player origin: http://${host}:${port}\n`);
});
