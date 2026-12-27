import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

import { extensionVersion, plan, stable } from "./plan.mjs";

test("highest eligible change wins once", () => {
  const next = (...msgs) => plan("v2.8.0", "2.8.0", msgs).next;
  assert.equal(next("feat(core)!: change format", "fix: edge"), "v3.0.0");
  assert.equal(next("feat: new", "refactor: move\n\nBREAKING CHANGE: retire command"), "v3.0.0");
  assert.equal(next("fix: repair", "feat(qa): demos", "feat: more"), "v2.9.0");
  for (const type of ["fix", "perf"]) assert.equal(next(type + ": change"), "v2.8.1");
  assert.equal(
    next("revert: feature", "docs: demo", "ci: test", "chore(release): v2.8.0", "merge branch"),
    null,
  );
  assert.equal(next("fix: revert regression"), "v2.8.1");
  assert.throws(() => plan("v2.9.0", "2.8.0", []));
  for (const tag of ["v2.8.0-beta", "wrong", "v02.8.0"]) assert.equal(stable.test(tag), false);
});

test("preview ignores unreachable tags, leaves history unchanged and rejects metadata drift", () => {
  const script = resolve("scripts/release/plan.mjs");
  for (const path of ["skills.json", "apps/vscode/package.json"]) {
    const cwd = mkdtempSync(join(tmpdir(), "release-test-"));
    const run = (...args) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
    const read = () =>
      JSON.parse(
        execFileSync(process.execPath, [script], { cwd, stdio: ["ignore", "pipe", "pipe"] }),
      );
    try {
      run("init", "-q", "-b", "main");
      run("config", "user.name", "Fixture");
      run("config", "user.email", "fixture@example.invalid");
      mkdirSync(join(cwd, "apps/vscode"), { recursive: true });
      writeFileSync(join(cwd, path), '{"version":"2.8.0"}');
      run("add", path);
      run("commit", "-qm", "initial");
      run("tag", "v2.8.0");
      run("switch", "-qc", "unrelated");
      run("commit", "-qm", "feat!: incompatible", "--allow-empty");
      run("tag", "v8.0.0");
      run("switch", "-q", "main");
      run("tag", "v3.0.0-rc.1");
      run("commit", "-qm", "fix: focus", "--allow-empty");
      const refs = run("show-ref");
      assert.equal(read().next, "v2.8.1");
      assert.equal(run("status", "--porcelain"), "");
      assert.equal(run("show-ref"), refs);
      writeFileSync(join(cwd, path), '{"version":"2.9.0"}');
      run("commit", "-qam", "chore: drift");
      assert.throws(read);
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  }
});

test("an upstream patch does not skip the extension's first minor release", () => {
  const plan = { previous: "v2.8.0", next: null };
  assert.equal(extensionVersion(plan, "v2.9.1"), "v2.9.0");
  assert.equal(extensionVersion(plan, "v2.8.3"), "v2.8.1");
  assert.equal(extensionVersion({ ...plan, next: "v2.8.1" }, "v2.9.1"), "v2.9.0");
  assert.equal(extensionVersion({ ...plan, next: "v2.8.1" }), "v2.8.1");
  assert.equal(extensionVersion({ ...plan, next: "v3.0.0" }, "v2.9.1"), "v3.0.0");
  assert.equal(extensionVersion(plan), null);
  assert.throws(() => extensionVersion(plan, "v2.7.0"));
  assert.throws(() => extensionVersion(plan, "v3.0.0"));
});
