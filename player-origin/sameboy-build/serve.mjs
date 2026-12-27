import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../artifacts/sameboy-build/out1");
const host = "127.0.0.1";
const port = 3102;
const mime = new Map([[".html", "text/html; charset=utf-8"], [".js", "text/javascript; charset=utf-8"], [".mjs", "text/javascript; charset=utf-8"], [".wasm", "application/wasm"], [".gb", "application/octet-stream"]]);

createServer(async (request, response) => {
  if (request.method !== "GET" && request.method !== "HEAD") return response.writeHead(405).end();
  const pathname = decodeURIComponent(new URL(request.url ?? "/", `http://${host}:${port}`).pathname);
  const relative = pathname === "/" ? "harness.html" : pathname.slice(1);
  const file = path.resolve(root, relative);
  if (!file.startsWith(`${root}${path.sep}`)) return response.writeHead(404).end();
  try {
    const details = await stat(file);
    if (!details.isFile()) throw new Error("not a file");
    response.writeHead(200, { "Content-Type": mime.get(path.extname(file)) ?? "application/octet-stream", "Content-Length": details.size, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
    if (request.method === "HEAD") response.end();
    else createReadStream(file).pipe(response);
  } catch {
    response.writeHead(404).end();
  }
}).listen(port, host);
