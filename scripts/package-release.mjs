/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cacheBuild } from "../../whalelife/market/tools/cache-official.mjs";

const checkout = fileURLToPath(new URL("../", import.meta.url));
const cache = join(checkout, ".artifacts", "official-packages");
const output = join(checkout, "dist", "release");
const { version, platform, arch } = JSON.parse(
  await readFile(join(checkout, "dist", "gallery", "BUILD.json"), "utf8"),
);
const pkg = JSON.parse(await readFile(join(checkout, "package.json"), "utf8"));
if (
  platform !== process.platform ||
  arch !== process.arch ||
  !["win32-x64", "darwin-arm64"].includes(`${platform}-${arch}`) ||
  version !== pkg.version ||
  !/^\d+\.\d+\.\d+$/.test(version)
) {
  throw Error("构建目标、版本与本机或图库源码不匹配，请在目标机器重新构建。");
}

const sourceCommit = execFileSync("git", ["rev-parse", "HEAD"], {
  cwd: checkout,
  encoding: "utf8",
}).trim();
const release = { version, platform, arch, sourceCommit };
const metadata = await cacheBuild({
  plugin: { id: "gallery" },
  release,
  checkout,
  cache,
});
const stem = `gallery-${version}-${platform}-${arch}`;
const filename = stem + ".wlpkg.gz";
await mkdir(output, { recursive: true });
await copyFile(
  join(cache, metadata.sha256 + ".wlpkg.gz"),
  join(output, filename),
);
const record = { id: "gallery", ...release, filename, ...metadata };
await writeFile(
  join(output, stem + ".json"),
  JSON.stringify(record, null, 2) + "\n",
);
console.log(JSON.stringify(record));
