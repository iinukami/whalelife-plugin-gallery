/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { hash, randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

// A separate process can unload the binding before Windows replaces the package.
if (process.argv[2] === "--probe-native") {
  const installed = await realpath(process.argv[3]);
  const require = createRequire(join(installed, "index.ts"));
  const modules = join(installed, "node_modules");
  const musl = process.platform === "linux" && require("detect-libc").isNonGlibcLinuxSync();
  const target = (musl ? "linuxmusl" : process.platform) + "-" + process.arch;
  assert((await realpath(require.resolve("sharp"))).startsWith(join(modules, "sharp") + sep));
  await require("sharp")({ create: { width: 1, height: 2, channels: 3, background: "#246" } }).webp().toBuffer();
  const bindingRoot = join(modules, "@img", "sharp-" + target) + sep;
  assert(Object.keys(require.cache).some((file) => file.startsWith(bindingRoot) && file.endsWith(".node")), "Packaged sharp native addon did not load");
  if (target === "darwin-arm64") {
    const library = "sharp-libvips-" + target;
    const dylib = await realpath(require.resolve("@img/" + library + "/binary"));
    assert(dylib.startsWith(join(modules, "@img", library) + sep) && dylib.endsWith(".dylib"), "Packaged libvips library is missing");
    const vips = process.report.getReport().sharedObjects.filter((file) => file.includes("libvips") && file.endsWith(".dylib"));
    assert((await Promise.all(vips.map((file) => realpath(file)))).includes(dylib), "libvips loaded from outside the installed gallery");
  }
  process.exit(0);
}

const [candidateFile, previousFile, ...extra] = process.argv.slice(2);
assert(candidateFile && !extra.length, "Usage: node scripts/smoke-package.mjs <candidate.wlpkg.gz> [previous.wlpkg.gz]");
const repo = await realpath(resolve(import.meta.dirname, ".."));
const host = join(dirname(repo), "whalelife");
const readJson = async (path) => JSON.parse(await readFile(path, "utf8"));
const hostVersion = (await readJson(join(host, "package.json"))).version;
const version = (await readJson(join(repo, "package.json"))).version;
const importFile = (path) => import(pathToFileURL(path).href);
const { boot } = await importFile(join(host, "core/index.ts"));
const { OfficialPlugins } = await importFile(join(host, "core/official-plugins.ts"));
const { replaceOfficialFiles } = await importFile(join(host, "core/official-package-files.ts"));
const registry = await readJson(join(host, "market/official-releases.json"));
const entry = registry.plugins.find((row) => row.id === "gallery");
assert(entry, "The host registry is missing gallery");
const target = process.platform + "-" + process.arch;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMQyk6GIAY4CwAyrgVB1AXvkQAAAABJRU5ErkJggg==", "base64");
const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==", "base64");
const config = { schemaVersion: 1, visionModelId: "fixture-vision", embeddingModelId: "fixture-embedding", topK: 9, allowOriginals: true };
const testsDir = join(repo, ".artifacts/tests");
await mkdir(testsDir, { recursive: true });
assert.equal(await realpath(testsDir), testsDir);
const run = await mkdtemp(join(testsDir, "gallery-package-"));
const cache = join(run, ".artifacts/official-packages");
const installed = join(run, "plugins/gallery");
const pluginData = join(installed, "data");
const password = randomUUID();
let app;

async function cachedRelease(path, releaseVersion) {
  const bytes = await readFile(path);
  const sha256 = hash("sha256", bytes);
  await writeFile(join(cache, sha256 + ".wlpkg.gz"), bytes, { flag: "wx" });
  return { version: releaseVersion, hostRange: hostVersion, platform: process.platform, arch: process.arch, sha256, dependencies: {} };
}

// A platform without an official predecessor can still have existing gallery data.
async function seedLegacyData(legacyVersion) {
  const source = join(run, "legacy-data-writer");
  await mkdir(source);
  await writeFile(join(source, "package.json"), '{"type":"module"}');
  for (const file of ["store.ts", "types.ts"]) {
    const bytes = execFileSync("git", ["-C", repo, "show", "v" + legacyVersion + ":src/" + file], { windowsHide: true });
    await writeFile(join(source, file), bytes);
  }
  const { Store, hash, indexText } = await importFile(join(source, "store.ts"));
  const store = new Store(pluginData);
  try {
    const asset = store.add(png, { mime: "image/png", width: 3, height: 2, frames: 1 },
      { description: "旧图", purposes: ["meme"] }, { kind: "local", key: "fixture" });
    const edited = store.edit(asset.id, asset.revision, { description: "保留的说明", tags: ["自定义标签", "鲸"] });
    store.putVector(asset.id, { values: [0, 1], model: "fixture-model", space: "fixture-space",
      dimensions: 2, textHash: hash(indexText(edited)) }, edited.revision);
    await writeFile(join(pluginData, "config.json"), JSON.stringify(config));
    return store.get(asset.id);
  } finally {
    store.close();
  }
}

function manager(releases) {
  return new OfficialPlugins(app.runtime, [{ ...entry, verifiedReleases: releases }], []);
}

async function install(release) {
  const packages = manager([release]);
  const plan = (await packages.list()).plugins.find((row) => row.id === "gallery");
  assert.equal(plan?.action, "install", plan?.reason);
  await packages.apply(plan);
}

async function galleryRequest() {
  const origin = "http://127.0.0.1:" + app.web.server.address().port;
  const login = await fetch(origin + "/api/login", { method: "POST", body: JSON.stringify({ password }), signal: AbortSignal.timeout(15000) });
  assert.equal(login.status, 200, await login.text());
  const cookie = login.headers.get("set-cookie").split(";")[0];
  return async (route, body) => {
    const response = await fetch(origin + "/plugins/gallery/" + route, {
      headers: { Cookie: cookie, Origin: origin }, method: body ? "POST" : "GET", body,
      redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) assert.fail(route + " (" + response.status + "): " + await response.text());
    return response;
  };
}

async function verifyInstalled(release, saved, upload = false) {
  const record = app.runtime.records.get("gallery");
  assert.equal(record?.status, "active", record?.error);
  assert.equal(record.manifest.version, release.version);
  const build = await readJson(join(installed, "BUILD.json"));
  assert.deepEqual([build.version, build.platform, build.arch], [release.version, process.platform, process.arch]);
  execFileSync(process.execPath, [fileURLToPath(import.meta.url), "--probe-native", installed], { windowsHide: true });
  const request = await galleryRequest();
  const state = await (await request("state?purpose=meme")).json();
  assert.equal(state.configError, "");
  assert.deepEqual(state.config, config);
  assert.deepEqual(state.items.find((asset) => asset.id === saved.id), saved);
  const db = new DatabaseSync(join(pluginData, "gallery.sqlite"), { readOnly: true });
  try {
    const row = db.prepare("SELECT space, model, dimensions, valuesBlob FROM vectors WHERE id = ?").get(saved.id);
    assert(row, "Stored vector missing");
    const values = Buffer.from(row.valuesBlob);
    assert.deepEqual([row.space, row.model, row.dimensions, values.length, values.readFloatLE(0), values.readFloatLE(4)],
      ["fixture-space", "fixture-model", 2, 8, 0, 1]);
  } finally {
    db.close();
  }
  assert.deepEqual(Buffer.from(await (await request("image?id=" + saved.id)).arrayBuffer()), png);
  const preview = await request("image?id=" + saved.id + "&preview=1");
  assert.equal(preview.headers.get("content-type"), "image/webp");
  const bytes = Buffer.from(await preview.arrayBuffer());
  assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
  assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  if (upload) {
    const { asset } = await (await request("upload?name=new.gif", gif)).json();
    assert.equal(asset.id, hash("sha256", gif));
    assert.deepEqual([asset.mime, asset.width, asset.height, asset.frames], ["image/gif", 1, 1, 1]);
  }
}

try {
  await mkdir(cache, { recursive: true });
  await mkdir(join(run, "config"));
  await writeFile(join(run, "config/config.json"), JSON.stringify({
    log: { level: "error" }, web: { host: "127.0.0.1", port: 0, password, open_browser_on_start: false },
    providers: [], personas: { a: { name: "A", file: "a.md" } },
    channels: { web: { persona: "a" } }, memory: { root: "memory" },
  }));
  const candidate = await cachedRelease(candidateFile, version);
  const previous = previousFile && await cachedRelease(previousFile);
  if (previous) {
    const record = entry.verifiedReleases.find((r) => r.platform === previous.platform &&
      r.arch === previous.arch && r.sha256 === previous.sha256 && !r.recognitionOnly);
    assert(record && ["0.1.4", "0.1.5"].includes(record.version),
      "Expected the host registry's v0.1.4 or v0.1.5 package for the current machine");
    previous.version = record.version;
  }
  app = await boot(run);
  const saved = await seedLegacyData(previous?.version ?? "0.1.5");
  if (previous) {
    await install(previous);
    await verifyInstalled(previous, saved);
    // Exercise the same reversible directory swap used by the host updater.
    await app.runtime.stop("gallery");
    const spec = ({ sha256 }) => ({ directory: "plugins/gallery", sha256 });
    const staged = await replaceOfficialFiles(run, spec(previous), spec(candidate));
    await staged.rollback();
    await app.runtime.loadPath("gallery");
    await verifyInstalled(previous, saved);
    const packages = manager([candidate, previous]);
    const plan = await packages.updatePlan("gallery", version);
    assert.equal(plan.action, "update", plan.reason);
    await packages.apply(plan);
  } else {
    await install(candidate);
  }
  await verifyInstalled(candidate, saved, true);
  await app.close();
  app = undefined;
  app = await boot(run);
  await verifyInstalled(candidate, saved);
  const request = await galleryRequest();
  assert.deepEqual(Buffer.from(await (await request("image?id=" + hash("sha256", gif))).arrayBuffer()), gif);
  console.log(JSON.stringify({ platform: target, node: process.version, hostVersion, version, sha256: candidate.sha256,
    scenario: previous ? `official v${previous.version} install, staged update rollback, official update` : "install over v0.1.5 data only",
    passed: ["old original, tags, metadata, vector and settings", "installed native image processing", "upload", "cold restart"] }, null, 2));
} finally {
  try {
    await app?.close();
  } finally {
    assert.equal(dirname(run), testsDir);
    assert.equal(await realpath(run), run);
    assert(!(await lstat(run)).isSymbolicLink());
    await rm(run, { recursive: true, force: true, maxRetries: 5 });
  }
}
