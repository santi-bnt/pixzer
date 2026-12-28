import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const fixtures = [
  {
    filename: "gb-2048.gb",
    url: "https://raw.githubusercontent.com/wyattferguson/2048-gb/167788105db659f2049dd2d537ee12f63d87b1e7/2048.gb",
    sha256: "46F9AB6A5E9ACB81C76E9C2C6526DB1ED4E03B4FB6F36C23FB786E31F9659FC5",
  },
  {
    filename: "gbc-gbhack.gbc",
    url: "https://raw.githubusercontent.com/statico/gbhack/e7848cd56edf51f7a6bf92d46542988ea004491c/site/gbhack.gbc",
    sha256: "F93A27E8B6272771BBBA96105A2754F27FFC3F8317D71C063BDBD60DD0D74527",
  },
  {
    filename: "gba-rkanoid.gba",
    url: "https://raw.githubusercontent.com/benoror/gbadev/b61cb1e8d6646789c833522a7d3d64adda27581a/public/roms/%40rkanoid%20MODERN%20-%20RECOMPILED.gba",
    sha256: "99AE825FFB1B7E8B48B33CD2715CEB8CA524858F99FEE4B22938489460083D94",
  },
  {
    filename: "nds-pongds.nds",
    url: "https://gitlab.com/aldatsa/pong-ds/-/raw/354dd3b611c98c0bc48555f4f681c918530564ee/releases/PongDS_v1.1.0.nds?inline=false",
    sha256: "102F3C58182AA1B9273B2825D67AD6E575A6223E2504B5FFC5370E117B764CD9",
  },
  {
    filename: "n64-pips-pong.z64",
    url: "https://raw.githubusercontent.com/DerekTurtleRoe/N64-PD-ROMS/dd4f601db20a6ba64c981dfe4e2c27d962ca666d/ROMS/Homebrew/Pip%27s%20Pong%20by%20Mr.%20Pips%20%28PD%29.z64",
    sha256: "BDA915A0709E3B5E8881743D778B58C2C136C168DE9143C8D896345C4B5F58CF",
  },
];

const allowedHosts = new Set(["raw.githubusercontent.com", "gitlab.com"]);
const outputDirectory =
  process.env.PIXZER_TEST_ROM_DIR ??
  path.join(os.tmpdir(), "pixzer-emulator-test-fixtures");
await mkdir(outputDirectory, { recursive: true });

for (const fixture of fixtures) {
  const source = new URL(fixture.url);
  if (source.protocol !== "https:" || !allowedHosts.has(source.hostname)) {
    throw new Error(`Unapproved emulator fixture host: ${source.hostname}`);
  }

  const response = await fetch(source, { redirect: "follow" });
  if (!response.ok) {
    throw new Error(
      `Could not fetch pinned fixture ${fixture.filename}: HTTP ${response.status}`,
    );
  }
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== "https:" || !allowedHosts.has(finalUrl.hostname)) {
    throw new Error(
      `Fixture redirected to an unapproved host: ${finalUrl.hostname}`,
    );
  }

  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash("sha256").update(bytes).digest("hex").toUpperCase();
  if (digest !== fixture.sha256) {
    throw new Error(`SHA-256 mismatch for ${fixture.filename}: ${digest}`);
  }
  const target = path.join(outputDirectory, fixture.filename);
  try {
    const existing = await readFile(target);
    const existingDigest = createHash("sha256")
      .update(existing)
      .digest("hex")
      .toUpperCase();
    if (existingDigest !== fixture.sha256) {
      throw new Error(
        `Refusing to overwrite an existing fixture with an unexpected SHA-256: ${fixture.filename}`,
      );
    }
    process.stdout.write(
      `${fixture.filename}: existing fixture verified ${existingDigest} (${existing.length} bytes)\n`,
    );
    continue;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      throw error;
  }
  await writeFile(target, bytes, { flag: "wx" });
  process.stdout.write(
    `${fixture.filename}: verified ${digest} (${bytes.length} bytes)\n`,
  );
}
