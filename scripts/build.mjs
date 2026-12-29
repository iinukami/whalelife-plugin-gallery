/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  cpSync,
  existsSync,
  rmSync,
  readdirSync,
  lstatSync,
  realpathSync,
} from "node:fs";
import { resolve, join, dirname, relative, sep } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { installLinuxPackages } from "./linux-native.mjs";
const root = fileURLToPath(new URL("../", import.meta.url)),
  out = join(root, "dist", "gallery");
const machine = `${process.platform}-${process.arch}`;
const args = process.argv.slice(2);
const candidate = /^--linux-candidate=(x64|arm64)$/.exec(args[0])?.[1];
if (
  args.length > 1 ||
  (args.length && !candidate && args[0] !== "--target=" + machine)
)
  throw Error("Native build target must match the running Node.js: " + machine);
const platform = candidate ? "linux" : process.platform;
const arch = candidate ?? process.arch;
const target = platform + "-" + arch;
const linux = target === "linux-x64" || target === "linux-arm64";
if (existsSync(out)) {
  if (
    resolve(realpathSync(out)) !== resolve(out) ||
    lstatSync(out).isSymbolicLink() ||
    existsSync(join(out, "data")) ||
    dirname(resolve(out)) !== resolve(root, "dist")
  )
    throw Error(
      "Refusing to replace a build containing user data or an unsafe path",
    );
  rmSync(out, { recursive: true });
}
mkdirSync(out, { recursive: true });
for (const file of [
  "LICENSE",
  "LICENSE-ADDITIONAL",
  "NOTICE.md",
  "THIRD_PARTY_NOTICES.md",
])
  cpSync(join(root, file), join(out, file));
for (const f of [
  "src",
  "index.ts",
  "plugin.yaml",
  "package.json",
  "package-lock.json",
  "README.md",
  "CONTRACT.md",
])
  if (existsSync(join(root, f)))
    cpSync(join(root, f), join(out, f), { recursive: true });
// npm run provides the actual CLI even with version managers. A direct Node
// invocation can run npm on PATH on POSIX; Windows ships npm-cli.js with Node.
const npmCli =
  process.env.npm_execpath ??
  (process.platform === "win32"
    ? join(
        dirname(process.execPath),
        "node_modules",
        "npm",
        "bin",
        "npm-cli.js",
      )
    : undefined);
function npm(cwd, params) {
  return execFileSync(
    npmCli ? process.execPath : "npm",
    npmCli ? [npmCli, ...params] : params,
    { cwd, encoding: "utf8", windowsHide: true },
  );
}
if (linux) {
  installLinuxPackages(out, arch, npm);
} else {
  const paths = npm(root, ["ls", "--omit=dev", "--all", "--parseable"]);
  for (const p of paths.trim().split(/\r?\n/).slice(1)) {
    const rel = relative(root, p);
    if (!rel.startsWith("node_modules" + sep) || rel.split(sep).includes(".."))
      throw Error("Unexpected dependency path");
    cpSync(p, join(out, rel), { recursive: true });
  }
}
// sharp can fall back to a different installed binding, including one in the
// checkout above dist/. Verify the packaged binding before emitting its inventory.
if (target !== machine) {
  console.log(
    "Linux candidate assembled. Run smoke-linux.mjs on both libc variants before release.",
  );
} else if (linux || target === "darwin-arm64" || target === "win32-x64") {
  const img = join(out, "node_modules", "@img");
  const require = createRequire(join(out, "package.json"));
  const musl = linux && require("detect-libc").isNonGlibcLinuxSync();
  const native = "sharp-" + (musl ? "linuxmusl-" + arch : target);
  const libvips = "sharp-libvips-" + target;
  if (!linux) {
    const expected = target === "darwin-arm64" ? [native, libvips] : [native];
    const actual = readdirSync(img).filter((name) => name.startsWith("sharp-"));
    if (
      expected.length !== actual.length ||
      expected.some((name) => !actual.includes(name))
    )
      throw Error(
        "Incorrect sharp platform packages; run npm ci --include=optional on " +
          target,
      );
  }
  if (target === "darwin-arm64") {
    const dylib = require.resolve("@img/" + libvips + "/binary");
    if (
      !dylib.startsWith(join(img, libvips) + sep) ||
      !dylib.endsWith(".dylib")
    )
      throw Error("The built gallery is missing its macOS libvips library");
  }
  const sharp = require(join(out, "node_modules", "sharp"));
  await sharp({
    create: { width: 2, height: 2, channels: 3, background: "#37b" },
  })
    .webp()
    .toBuffer();
  const bindingRoot = join(img, native) + sep;
  if (
    !Object.keys(require.cache).some(
      (p) => p.startsWith(bindingRoot) && p.endsWith(".node"),
    )
  )
    throw Error(
      "sharp did not load the packaged " + target + " native binding",
    );
}
const files = {};
function visit(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) visit(p);
    else
      files[relative(out, p).replaceAll("\\", "/")] = createHash("sha256")
        .update(readFileSync(p))
        .digest("hex");
  }
}
visit(out);
writeFileSync(
  join(out, "BUILD.json"),
  JSON.stringify(
    {
      version: JSON.parse(readFileSync(join(out, "package.json"), "utf8"))
        .version,
      node: process.version,
      platform,
      arch,
      files,
    },
    null,
    2,
  ),
);
console.log(`Built ${Object.keys(files).length} files in ${out}`);
