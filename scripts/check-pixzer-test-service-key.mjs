import { readFile } from "node:fs/promises";

const expectedProjectRef = "zkgvbxcanjuqbnvrnnmc";
const environmentPath = new URL("../.env.local", import.meta.url);

function parseEnvironment(source) {
  const values = new Map();
  for (const line of source.split(/\r?\n/u)) {
    const match = line.match(/^\s*([^#=\s]+)\s*=(.*)$/u);
    if (!match) continue;
    const [, name] = match;
    let value = match[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (values.has(name)) throw new Error(`duplicate-${name}`);
    values.set(name, value);
  }
  return values;
}

try {
  const values = parseEnvironment(await readFile(environmentPath, "utf8"));
  const urlText = values.get("NEXT_PUBLIC_PIXZER_TEST_SUPABASE_URL");
  const secretKey = values.get("PIXZER_TEST_SUPABASE_SECRET_KEY");
  const url = new URL(urlText ?? "");
  if (
    url.protocol !== "https:" ||
    url.hostname !== `${expectedProjectRef}.supabase.co` ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !secretKey ||
    !/^sb_secret_[A-Za-z0-9_-]{12,}$/u.test(secretKey)
  ) {
    throw new Error("test-environment-invalid");
  }

  const response = await fetch(
    new URL("/rest/v1/drive_connections?select=user_id&limit=0", url),
    {
      headers: {
        apikey: secretKey,
        "user-agent": "pixzer-supabase-integration-test/1.0",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    },
  );
  const responseBody = await response.text();
  if (!response.ok) {
    let providerCode = "unknown";
    try {
      const body = JSON.parse(responseBody);
      if (typeof body.code === "string") providerCode = body.code;
    } catch {
      // Keep provider response bodies and credentials out of test output.
    }
    console.error(
      `Supabase Test privileged-key integration check failed: HTTP ${response.status} (${providerCode}).`,
    );
    process.exitCode = 1;
  } else {
    const rpcResponse = await fetch(
      new URL("/rest/v1/rpc/consume_drive_user_rate_limit", url),
      {
        method: "POST",
        headers: {
          apikey: secretKey,
          "content-type": "application/json",
          "user-agent": "pixzer-supabase-integration-test/1.0",
        },
        body: JSON.stringify({ p_user_id: null, p_action: "drive_status" }),
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      },
    );
    const rpcBody = await rpcResponse.text();
    let rpcCode = "unknown";
    try {
      const body = JSON.parse(rpcBody);
      if (typeof body.code === "string") rpcCode = body.code;
    } catch {
      // Keep provider response bodies and credentials out of test output.
    }
    if (rpcResponse.status !== 400 || rpcCode !== "22023") {
      console.error(
        `Supabase Test rate-limit RPC integration check failed: HTTP ${rpcResponse.status} (${rpcCode}).`,
      );
      process.exitCode = 1;
    } else {
      console.log(
        "Supabase Test privileged-key integration checks passed: table HTTP 200 (limit=0); rate-limit RPC reached and rejected null user with SQLSTATE 22023 without writing a row.",
      );
    }
  }
} catch (error) {
  const reason = error instanceof Error ? error.message : "unknown";
  console.error(`Supabase Test privileged-key integration check failed: ${reason}.`);
  process.exitCode = 1;
}
