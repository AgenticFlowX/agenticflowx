import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { metadata, provenance } from "./blueprint.mjs";
import { checkJobs, repo, validatePR, validateSquash } from "./gate.mjs";
import { reconcile, waitForDraft } from "./github.mjs";
import { digest, file, manifest, names, tag, verifyInventory } from "./package.mjs";
import { propose } from "./propose.mjs";
import { check, command, deliver } from "./store.mjs";

test("accept only the empty checkout placeholder alongside release files", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "release-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const add = (name, data = "") => writeFileSync(join(dir, name), data);
  add(file);
  verifyInventory(dir, true);
  add(".gitkeep");
  verifyInventory(dir, true);
  assert.throws(() => verifyInventory(dir, false));
  for (const name of names) add(name);
  verifyInventory(dir, false);
  assert.throws(() => verifyInventory(dir, true));
  add(".gitkeep", "unexpected");
  assert.throws(() => verifyInventory(dir, false));
  add(".gitkeep");
  add(".other");
  assert.throws(() => verifyInventory(dir, false));
});

test("reject stale, untrusted and unrelated merges or missing gates", () => {
  const pr = {
    title: "chore(release): " + tag,
    merged: true,
    merge_commit_sha: "sha",
    base: { repo: { full_name: repo }, ref: "main", sha: "base" },
    head: { ref: "release/" + tag, repo: { full_name: repo }, sha: "head" },
  };
  const check = (p, extra = []) =>
    validatePR(p, "sha", "base", "head", ["apps/vscode/package.json", "CHANGELOG.md", ...extra]);
  check(pr);
  for (const changes of [
    { merged: false },
    { merge_commit_sha: "other" },
    { head: { ...pr.head, repo: { full_name: "fork" } } },
    { title: "feature" },
  ])
    assert.throws(() => check({ ...pr, ...changes }));
  assert.throws(() => check(pr, [".github/workflows/publish-stores.yml"]));
  for (const conclusion of ["skipped", "failure", null])
    assert.throws(() => checkJobs([{ name: "host", conclusion }], ["host"]));
  assert.throws(() => checkJobs([], ["CodeQL"]));
});

test("read back a delayed draft without repeating creation", async () => {
  const draft = { id: 42 };
  const states = [undefined, undefined, draft];
  const pauses = [];
  assert.equal(
    await waitForDraft(
      () => states.shift(),
      (ms) => pauses.push(ms),
    ),
    draft,
  );
  assert.deepEqual(pauses, [1000, 2000]);
  await assert.rejects(
    waitForDraft(
      () => undefined,
      async () => {},
    ),
    /not visible/,
  );
});

test("resume only missing draft uploads, stop on conflicts", () => {
  const bytes = (n) => Buffer.from(n);
  const assets = names.map((name) => ({ name, state: "uploaded" }));
  for (let i = 0; i <= names.length; i++)
    assert.deepEqual(
      reconcile(assets.slice(0, i), false, (a) => bytes(a.name), bytes),
      names.slice(i),
    );
  assert.throws(() => reconcile([], true, () => {}, bytes));
  assert.throws(() => reconcile(assets, true, () => bytes("corrupt"), bytes));
  assert.throws(() => reconcile([...assets, ...assets], false, (a) => bytes(a.name), bytes));
});

test("a delayed listing or download never triggers a duplicate upload", async () => {
  for (const store of ["open-vsx", "visual-studio-marketplace"]) {
    const bytes = Buffer.from("verified package");
    const previous = "1.0.0";
    let version = previous;
    let status = 404;
    const fetch = async (url) => {
      if (url.endsWith("latest") || url.includes("items?"))
        return globalThis.Response.json({
          namespace: "agenticflowx",
          name: "agenticflowx",
          version,
          VersionValue: version,
        });
      assert(url.includes("/" + manifest.version + "/"));
      return new globalThis.Response(bytes, { status });
    };
    const probe = () => check(store, previous, digest(bytes), fetch);
    assert.equal(await probe(), "missing");
    status = 429;
    await assert.rejects(probe(), /429/);
    status = 200;
    await assert.rejects(check(store, previous, "wrong", fetch), /checksum/);
    assert.equal(await probe(), "processing");
    let waits = 0;
    const result = await deliver({
      probe,
      live: true,
      submit: () => assert.fail("already submitted"),
      wait: () => {
        if (++waits === 14) version = manifest.version;
      },
    });
    assert.equal(result, "verified");
    status = 404;
    assert.equal(await probe(), "processing");
  }
});

test("one submission, no writes on dry run, ambiguity or verified destination", async () => {
  for (const store of ["open-vsx", "visual-studio-marketplace"]) {
    assert(command(store, file).includes(file));
    let writes = 0;
    const run = (probe, live = true) =>
      deliver({ probe, submit: () => writes++, wait: async () => {}, live });
    await run(() => "missing", false);
    await assert.rejects(run(() => "unknown"));
    await run(() => "verified");
    assert.equal(writes, 0);
    await assert.rejects(run(() => "missing"));
    assert.equal(writes, 1);
    await run(() => "verified");
    assert.equal(writes, 1);
    let n = 0;
    assert.equal(await run(() => (++n < 4 ? "missing" : "verified")), "verified");
    assert.equal(writes, 2);
  }
  assert.throws(() => command("unregistered", file));
});

test("a repeated proposal returns the same PR and rejects stale heads", () => {
  const pulls = [];
  const create = () => {
    pulls.push({
      head: { ref: "release/" + tag, sha: "tested", repo: { full_name: repo } },
      title: "chore(release): " + tag,
      html_url: "pr",
    });
    return "pr";
  };
  assert.equal(propose(pulls, "tested", create), "pr");
  assert.equal(propose(pulls, "tested", create), "pr");
  assert.equal(pulls.length, 1);
  assert.throws(() => propose(pulls, "stale", create));
});

test("squash must preserve the release tree and parent", () => {
  const candidate = { parents: [{ sha: "base" }], tree: { sha: "tree" }, sha: "head" };
  assert.equal(validateSquash(candidate, "base", "tree"), "head");
  const correction = { ...candidate, parents: [{ sha: "proposal" }, { sha: "base" }] };
  assert.equal(validateSquash(correction, "base", "tree"), "head");
  assert.throws(() => validateSquash(correction, "base", "changed"));
  assert.throws(() => validateSquash(correction, "newer", "tree"));
  assert.throws(() => validateSquash(candidate, "base", "drift"));
  assert.throws(() => validateSquash(candidate, "advanced", "tree"));
  assert.throws(() => validateSquash({ ...candidate, parents: [] }, "base", "tree"));
});

test("advance Blueprint publication only if the reviewed host bytes still match", () => {
  const record = JSON.parse(readFileSync(metadata));
  const bytes = readFileSync("apps/vscode/resources/host-workflows/afx-blueprint/SKILL.md");
  assert.deepEqual(provenance(record, bytes, bytes, "v3.0.0"), {
    ...record,
    publication: "v3.0.0",
  });
  assert.throws(() => provenance(record, bytes, Buffer.from("changed"), "v3.0.0"));
  assert.throws(() => provenance({ ...record, sha256: "incorrect" }, bytes, bytes, "v3.0.0"));
});
