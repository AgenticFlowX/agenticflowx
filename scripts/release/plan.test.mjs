import assert from "node:assert/strict";
import test from "node:test";

import { plan, stable } from "./plan.mjs";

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
