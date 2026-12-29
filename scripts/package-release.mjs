/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cacheBuild } from "../../whalelife/market/tools/cache-official.mjs";
import { verifyLinuxPackages } from "./linux-native.mjs";

const checkout = fileURLToPath(new URL("../", import.meta.url));
const cache = join(checkout, ".artifacts", "official-packages");
const output = join(checkout, "dist", "release");
const { version, platform, arch } = JSON.parse(
  await readFile(join(checkout, "dist", "gallery", "BUILD.json"), "utf8"),
);
const pkg = JSON.parse(await readFile(join(checkout, "package.json"), "utf8"));
const args = process.argv.slice(2);
const candidate = /^--linux-candidate=(x64|arm64)$/.exec(args[0])?.[1];
const target = candidate
  ? "linux-" + candidate
  : process.platform + "-" + process.arch;
if (
  args.length > 1 ||
  (args.length && !candidate) ||
  target !== `${platform}-${arch}` ||
  !["win32-x64", "darwin-arm64", "linux-x64", "linux-arm64"].includes(target) ||
  version !== pkg.version ||
  !/^\d+\.\d+\.\d+$/.test(version)
) {
  throw Error("安装包目标或版本与构建清单、图库源码不匹配。");
}
if (platform === "linux")
  verifyLinuxPackages(join(checkout, "dist", "gallery"), arch);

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
if (platform === "linux") {
  record.libc = ["glibc", "musl"];
  record.builtOn = process.platform + "-" + process.arch;
}
await writeFile(
  join(output, stem + ".json"),
  JSON.stringify(record, null, 2) + "\n",
);
console.log(JSON.stringify(record));
