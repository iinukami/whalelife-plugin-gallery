/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
} from "node:fs";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

// The store selects by OS and CPU. sharp selects the libc variant at runtime.
export function installLinuxPackages(out, arch, npm) {
  const modules = join(out, "node_modules");
  for (const libc of ["glibc", "musl"]) {
    const scratch = mkdtempSync(join(dirname(out), "gallery-" + libc + "-"));
    try {
      for (const file of ["package.json", "package-lock.json"])
        cpSync(join(out, file), join(scratch, file));
      npm(scratch, [
        "ci",
        "--os=linux",
        "--cpu=" + arch,
        "--libc=" + libc,
        "--omit=dev",
        "--include=optional",
        "--ignore-scripts",
        "--no-bin-links",
        "--no-audit",
        "--no-fund",
      ]);
      const source = join(scratch, "node_modules");
      if (libc === "glibc") {
        cpSync(source, modules, {
          recursive: true,
          filter: (file) => file !== join(source, ".package-lock.json"),
        });
      } else {
        for (const prefix of ["sharp-linuxmusl-", "sharp-libvips-linuxmusl-"]) {
          const pkg = join("@img", prefix + arch);
          cpSync(join(source, pkg), join(modules, pkg), { recursive: true });
        }
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
    }
  }
  verifyLinuxPackages(out, arch);
}

export function verifyLinuxPackages(out, arch) {
  assert(["x64", "arm64"].includes(arch), "Unsupported Linux architecture");
  const img = join(out, "node_modules", "@img");
  const expected = [];
  for (const variant of ["linux", "linuxmusl"]) {
    const suffix = variant + "-" + arch;
    const names = ["sharp-" + suffix, "sharp-libvips-" + suffix];
    expected.push(...names);
    for (const name of names) {
      const dir = join(img, name, "lib");
      const files = readdirSync(dir).filter(
        (file) => file.endsWith(".node") || file.startsWith("libvips-cpp.so."),
      );
      assert.equal(files.length, 1, "Missing or ambiguous binary in " + name);
      const bytes = readFileSync(join(dir, files[0]));
      // ELF64, little-endian, ET_DYN. EM_X86_64 = 62, EM_AARCH64 = 183.
      assert(bytes.subarray(0, 6).equals(Buffer.from("\x7fELF\x02\x01")), name);
      assert.equal(bytes.readUInt16LE(16), 3, name);
      assert.equal(bytes.readUInt16LE(18), arch === "x64" ? 62 : 183, name);
      const libc = variant === "linux" ? "libc.so.6" : "libc.musl-";
      assert(bytes.includes(libc), "Wrong libc in " + name);
    }
  }
  const actual = readdirSync(img).filter((name) => name.startsWith("sharp-"));
  assert.deepEqual(
    actual.sort(),
    expected.sort(),
    "Unexpected sharp platform packages",
  );
}
