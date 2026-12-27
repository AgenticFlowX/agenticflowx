import assert from "node:assert/strict";
import test from "node:test";

import { selectPin } from "./automatic.mjs";
import { checked, validatePaths } from "./driver.mjs";
import { plan } from "./plan.mjs";

test("adopt only a compatible, stable, changed core", () => {
  const here = "a".repeat(40),
    changed = "b".repeat(40);
  const choose = (tag, tree = changed, flags = {}) =>
    selectPin("v2.9.1", here, { tag_name: tag, ...flags }, tree);
  assert.equal(choose("v2.9.1", here), undefined);
  assert.equal(choose("v2.9.2", here), undefined);
  assert.equal(choose("v2.10.0"), "v2.10.0");
  for (const tag of ["v2.9.1", "v2.8.0", "v2.10.0-beta", "v3.0.0", "main"])
    assert.throws(() => choose(tag));
  for (const flags of [{ draft: true }, { prerelease: true }])
    assert.throws(() => choose("v2.9.2", changed, flags));
});

test("qualify only the expected repository, workflow, event, branch and commit", () => {
  const run = {
    head_repository: { full_name: "org/project" },
    path: ".github/workflows/check.yml",
    event: "workflow_dispatch",
    head_sha: "tested",
    head_branch: "temporary",
    conclusion: "success",
  };
  const verify = (diff) =>
    checked({ ...run, ...diff }, "org/project", "check", "tested", "temporary");
  verify({});
  for (const diff of [
    { head_repository: { full_name: "fork/project" } },
    { head_sha: "stale" },
    { head_branch: "main" },
    { path: "other" },
    { event: "pull_request" },
    { conclusion: null },
    { conclusion: "skipped" },
    { conclusion: "failure" },
  ])
    assert.throws(() => verify(diff));
});
test("normal and squash merges select the same version", () => {
  const preview = (...titles) => plan("v2.9.0", "2.9.0", titles).next;
  assert.equal(
    preview("Merge pull request #3 from owner/topic\n\nfeat(core): add a skill"),
    "v2.10.0",
  );
  assert.equal(preview("fix(core): fix a skill (#4)"), "v2.9.1");
  assert.equal(preview("feat!: new interface", "fix: repair"), "v3.0.0");
  assert.equal(preview("docs: changes", "ci: automate", "chore(release): v2.9.0"), null);
});
test("version-only changes cannot introduce application or workflow edits", () => {
  const check = (paths) =>
    validatePaths(paths, ["version", "notes"], (path) => path === "generated");
  check(["version", "notes", "generated"]);
  assert.throws(() => check(["version"]));
  assert.throws(() => check(["version", "notes", ".github/workflows/release.yml"]));
});
