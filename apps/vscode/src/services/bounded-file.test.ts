/**
 * Bounded file read tests.
 *
 * @see docs/specs/231-app-vscode-blueprint/spec.md [FR-5] [FR-15]
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { BoundedFileError, readBoundedFile } from "./bounded-file";

describe("readBoundedFile", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "afx-bounded-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads a regular file within the limit", async () => {
    const file = path.join(dir, "a.json");
    await writeFile(file, '{"ok":true}');
    expect((await readBoundedFile(file, { maxBytes: 64 })).toString("utf8")).toBe('{"ok":true}');
  });

  it("rejects oversize files, directories and refused symlinks with the given messages", async () => {
    const big = path.join(dir, "big.txt");
    await writeFile(big, "x".repeat(65));
    await expect(
      readBoundedFile(big, { maxBytes: 64, messages: { "too-large": "Too big." } }),
    ).rejects.toMatchObject({ problem: "too-large", message: "Too big." });

    const folder = path.join(dir, "folder");
    await mkdir(folder);
    await expect(readBoundedFile(folder, { maxBytes: 64 })).rejects.toBeInstanceOf(
      BoundedFileError,
    );

    const target = path.join(dir, "target.txt");
    const link = path.join(dir, "link.txt");
    await writeFile(target, "secret");
    await symlink(target, link);
    await expect(
      readBoundedFile(link, { maxBytes: 64, rejectSymlink: true }),
    ).rejects.toMatchObject({ problem: "symlink" });
    expect((await readBoundedFile(link, { maxBytes: 64 })).toString("utf8")).toBe("secret");
  });

  it("passes through missing-file errors", async () => {
    await expect(
      readBoundedFile(path.join(dir, "missing"), { maxBytes: 64 }),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });
});
