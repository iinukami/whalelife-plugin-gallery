/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { hash } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const sha256 = (bytes) => hash("sha256", bytes);
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const { platform, arch } = process;

// This verifier runs from a single file, including in an offline Alpine container.
function unpack(archive, digest, root) {
  const compressed = readFileSync(archive);
  assert.equal(sha256(compressed), digest, "Package checksum mismatch");
  const data = gunzipSync(compressed, { maxOutputLength: 128 * 1024 * 1024 });
  const end = data.indexOf(10);
  assert(end > 0 && end < 1024 * 1024);
  const { format, files } = JSON.parse(data.toString("utf8", 0, end));
  assert.equal(format, 1);
  assert(Array.isArray(files) && files.length > 0 && files.length <= 5000);
  let offset = end + 1;
  const hashes = new Map();
  for (const file of files) {
    const { path, size } = file;
    assert(!/[\\:\x00-\x1f]/.test(path) && !/^(data|config|logs|\.git|\.artifacts)\//i.test(path));
    assert(path.split("/").every((part) => part && part !== "." && part !== ".."));
    assert(Number.isSafeInteger(size) && size >= 0 && offset + size <= data.length);
    const bytes = data.subarray(offset, offset + size);
    offset += size;
    assert.equal(sha256(bytes), file.sha256, path);
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, bytes, { flag: "wx" });
    hashes.set(path, file.sha256);
  }
  assert.equal(offset, data.length);
  const build = readJson(join(root, "BUILD.json"));
  hashes.delete("BUILD.json");
  assert.deepEqual(build.files, Object.fromEntries(hashes));
  const pkg = readJson(join(root, "package.json"));
  assert.equal(pkg.name, "whalelife-plugin-gallery");
  assert.deepEqual([build.version, build.platform, build.arch], [pkg.version, platform, arch]);
  return build.version;
}

function nativeModules(root) {
  const require = createRequire(join(root, "index.ts"));
  const img = join(root, "node_modules", "@img");
  const result = {};
  let target = platform + "-" + arch;
  if (platform === "linux") {
    // Use mapped files: a system installation of libvips cannot satisfy this check.
    const maps = readFileSync("/proc/self/maps", "utf8");
    if (/\/ld-musl-|\/libc\.musl-/.test(maps)) {
      result.libc = "musl";
      target = "linuxmusl-" + arch;
    } else {
      assert(process.report.getReport().header.glibcVersionRuntime, "Unknown Linux libc");
      result.libc = "glibc";
    }
    const library = join(img, "sharp-libvips-" + target, "lib", "libvips-cpp.so");
    const loaded = maps.split("\n").find((line) => line.includes(library));
    assert(loaded, "Expected the packaged " + target + " libvips in /proc/self/maps");
    result.libvips = relative(root, loaded.slice(loaded.indexOf(library)));
  }
  const prefix = join(img, "sharp-" + target) + sep;
  const binding = Object.keys(require.cache).find((file) => file.startsWith(prefix) && file.endsWith(".node"));
  assert(binding, "Expected the packaged " + target + " sharp binding");
  result.binding = relative(root, binding);
  return result;
}

async function exercise(write) {
  const root = process.cwd();
  const source = (file) => import(pathToFileURL(join(root, "src", file)).href);
  const { Gallery } = await source("runtime.ts");
  const { Store, indexText } = await source("store.ts");
  const { configOf } = await source("types.ts");
  const { inspectImage, sampledFrames } = await source("media.ts");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMQyk6GIAY4CwAyrgVB1AXvkQAAAABJRU5ErkJggg==", "base64");
  const gif = Buffer.from("R0lGODlhAgACAIAAAExpcf///yH/C05FVFNDQVBFMi4wAwEAAAAh+QQFCgAAACwAAAAAAgACAAACAoxTACH5BAUKAAAALAAAAAACAAIAgExpcQAAAAICjFMAOw==", "base64");
  const config = { schemaVersion: 1, visionModelId: "offline-vision", embeddingModelId: "offline-vector", topK: 9, allowOriginals: true };
  const edit = { description: "两帧动图", tags: ["保留", "鲸"] };
  const vector = { values: [0, 1], dimensions: 2, space: "offline", model: config.embeddingModelId, textHash: sha256(indexText(edit)) };
  const store = new Store(join(root, "data"));
  const settings = join(store.root, "config.json");
  const app = new Gallery(store, {}, () => configOf(readJson(settings)), new AbortController().signal);
  try {
    if (write) {
      writeFileSync(settings, JSON.stringify(config), { flag: "wx" });
      await app.ingest(png, {}, { kind: "local", key: "fixture.png" }, app.signal);
      const asset = await app.ingest(gif, { purposes: ["meme"] }, { kind: "local", key: "fixture.gif" }, app.signal);
      const edited = store.edit(asset.id, asset.revision, edit);
      store.putVector(asset.id, vector, edited.revision);
    }
    assert.deepEqual(app.config(), config);
    const image = store.get(sha256(png));
    const animation = store.get(sha256(gif));
    assert.deepEqual([image.mime, image.width, image.height], ["image/png", 3, 2]);
    assert.deepEqual([animation.mime, animation.frames, animation.indexState], ["image/gif", 2, "ready"]);
    assert.equal(animation.description, edit.description);
    assert.deepEqual(animation.tags, edit.tags);
    assert.deepEqual(store.vector(animation.id), vector);
    for (const bytes of [png, gif]) {
      const id = sha256(bytes);
      assert.deepEqual(readFileSync(store.path(id)), bytes);
      const preview = await app.preview(id, app.signal);
      assert.equal((await inspectImage(preview)).mime, "image/webp");
    }
    const { frames } = await sampledFrames(readFileSync(store.path(animation.id)), app.signal);
    assert.equal(frames.length, 2);
    assert.notEqual(frames[0], frames[1]);
    return nativeModules(root);
  } finally {
    await app.stop();
  }
}

async function run(root, phase) {
  const worker = fork(import.meta.filename, [phase], { cwd: root, windowsHide: true });
  let evidence;
  worker.once("message", (result) => { evidence = result; });
  const [code] = await once(worker, "exit");
  assert.equal(code, 0, phase + " failed");
  assert(evidence);
  return evidence;
}

if (process.send && ["write", "reopen"].includes(process.argv[2])) {
  process.send(await exercise(process.argv[2] === "write"));
} else {
  const [archive, digest, ...extra] = process.argv.slice(2);
  assert(archive && /^[0-9a-f]{64}$/i.test(digest) && !extra.length, "Usage: node smoke-linux.mjs <gallery.wlpkg.gz> <sha256>");
  const base = realpathSync(tmpdir());
  const root = mkdtempSync(join(base, "gallery-offline-"));
  try {
    const version = unpack(archive, digest.toLowerCase(), root);
    const native = await run(root, "write");
    assert.deepEqual(await run(root, "reopen"), native);
    console.log(JSON.stringify({
      platform, arch, ...native, node: process.version, version, sha256: digest.toLowerCase(),
      passed: ["archive", "PNG", "WebP previews", "two-frame GIF", "originals", "tags", "description", "vector", "settings", "process restart"],
    }));
  } finally {
    assert.equal(dirname(root), base);
    assert.equal(realpathSync(root), root);
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
