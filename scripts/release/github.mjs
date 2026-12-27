// @see docs/specs/520-ci-publish/spec.md [FR-2]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import { releasedTree } from "./automatic.mjs";
import { advance } from "./driver.mjs";
import { api, gh, main, repo } from "./gate.mjs";
import { names, tag, verify } from "./package.mjs";
import { git } from "./plan.mjs";

export function reconcile(assets, published, read, local) {
  const missing = new Set(names);
  for (const asset of assets) {
    assert(
      missing.delete(asset.name) && asset.state === "uploaded",
      "Unexpected or incomplete asset",
    );
    assert(read(asset).equals(local(asset.name)), "Asset conflict: " + asset.name);
  }
  if (published) assert.equal(missing.size, 0);
  return [...missing];
}
// GitHub can acknowledge draft creation before the release list reflects it.
export async function waitForDraft(find, wait = delay) {
  for (const ms of [0, 1000, 2000, 4000, 8000, 15000]) {
    if (ms) await wait(ms);
    const draft = find();
    if (draft) return draft;
  }
  throw Error("Draft creation acknowledged but not visible. Check GitHub before resuming.");
}
async function publish() {
  const { source, pin, upstream } = verify();
  if (process.env.AUTOMATIC === "true") {
    const released = releasedTree(pin);
    assert.equal(released.sha, upstream);
    assert.equal(released.tree, git("rev-parse", "HEAD:apps/vscode/resources/skills/agenticflowx"));
    advance(repo, tag);
  }
  assert.equal(source, main());
  const ref = "refs/tags/" + tag;
  const remote = () => git("ls-remote", "origin", ref, ref + "^{}");
  if (!remote()) {
    git("config", "user.name", "github-actions[bot]");
    git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
    git("tag", "-a", tag, source, "-m", tag);
    assert.equal(main(), source);
    git("push", "origin", ref);
  }
  assert(
    remote()
      .split("\n")
      .includes(source + "\t" + ref + "^{}"),
    "Wrong or lightweight tag",
  );
  const find = () => api("releases?per_page=100").find((r) => r.tag_name === tag);
  let release = find();
  if (!release) {
    const notes = readFileSync("CHANGELOG.md", "utf8")
      .split("## [" + tag.slice(1) + "]")[1]
      ?.split("\n## [")[0]
      .split("\n")
      .slice(1)
      .join("\n")
      .trim();
    assert(notes);
    gh(
      "release",
      "create",
      tag,
      "--draft",
      "--verify-tag",
      "--target",
      source,
      "--title",
      tag,
      "--notes",
      notes,
    );
    release = await waitForDraft(find);
  }
  assert(release && !release.prerelease && release.target_commitish === source);
  const compare = (r) =>
    reconcile(
      r.assets,
      !r.draft,
      (a) =>
        execFileSync(
          "gh",
          [
            "api",
            "repos/" + repo + "/releases/assets/" + a.id,
            "-H",
            "Accept: application/octet-stream",
          ],
          { maxBuffer: 64 * 1024 * 1024 },
        ),
      (name) => readFileSync("bin/" + name),
    );
  for (const name of compare(release)) gh("release", "upload", tag, "bin/" + name);
  assert.equal(compare(find()).length, 0);
  if (release.draft) gh("release", "edit", tag, "--draft=false", "--latest");
  assert.equal(api("releases/tags/" + tag).draft, false);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await publish();
