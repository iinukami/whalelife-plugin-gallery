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
import { spawnSync } from "node:child_process";
const root = fileURLToPath(new URL("../", import.meta.url)),
  out = join(root, "dist", "gallery");
const target = `${process.platform}-${process.arch}`;
const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== "--target=" + target))
  throw Error("Native build target must match the running Node.js: " + target);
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
const npmArgs = ["ls", "--omit=dev", "--all", "--parseable"];
const result = spawnSync(
  npmCli ? process.execPath : "npm",
  npmCli ? [npmCli, ...npmArgs] : npmArgs,
  { cwd: root, encoding: "utf8", windowsHide: true },
);
if (result.status !== 0)
  throw Error(result.stderr || "Cannot resolve production dependencies");
for (const p of result.stdout.trim().split(/\r?\n/).slice(1)) {
  const rel = relative(root, p);
  if (!rel.startsWith("node_modules" + sep) || rel.split(sep).includes(".."))
    throw Error("Unexpected dependency path");
  cpSync(p, join(out, rel), { recursive: true });
}
// sharp can fall back to a different installed binding, including one in the
// checkout above dist/. Verify the packaged binding before emitting its inventory.
if (target === "darwin-arm64" || target === "win32-x64") {
  const img = join(out, "node_modules", "@img");
  const native = "sharp-" + target;
  const libvips = "sharp-libvips-" + target;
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
  const require = createRequire(join(out, "package.json"));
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
      platform: process.platform,
      arch: process.arch,
      files,
    },
    null,
    2,
  ),
);
console.log(`Built ${Object.keys(files).length} files in ${out}`);
