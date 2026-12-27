// @see docs/specs/510-ci-release/spec.md [FR-2] [FR-3] [FR-4]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { metadata } from "./blueprint.mjs";
import { api, context, output, qualify, scope, stage } from "./driver.mjs";
import { repo, requiredWorkflows } from "./gate.mjs";
import { manifest } from "./package.mjs";
import { extensionVersion, git, preview, stable } from "./plan.mjs";

const upstream = "AgenticFlowX/afx";
const root = "apps/vscode/resources/skills/agenticflowx";
export function selectPin(current, local, release, tree) {
  const next = release.tag_name;
  assert(
    !release.draft && !release.prerelease && stable.test(next) && stable.test(current),
    "Stable AFX release required",
  );
  assert.match(tree, /^[0-9a-f]{40}$/);
  assert(next.localeCompare(current, "en", { numeric: true }) >= 0, "Upstream downgrade");
  if (tree === local) return undefined;
  assert.notEqual(current, next, "The current release has drifted");
  assert.equal(next.split(".")[0], current.split(".")[0], "Review new core major");
  return next;
}
export function releasedTree(pin) {
  assert(stable.test(pin));
  const sha = api(upstream, "commits/" + pin).sha;
  assert.match(sha, /^[0-9a-f]{40}$/);
  const skills = api(upstream, "contents/skills?ref=" + sha);
  const core = skills.find((entry) => entry.type === "dir" && entry.name === "agenticflowx");
  assert(core, "Missing upstream core");
  return { sha, tree: core.sha };
}
async function run(mode) {
  context(repo);
  if (mode === "qualify") return qualify(repo, requiredWorkflows);
  assert(["plan", "stage"].includes(mode));
  const plan = preview();
  const release = api(upstream, "releases/latest");
  const { tree, sha } = releasedTree(release.tag_name);
  const pin = selectPin(manifest.afxSkillsPin, git("rev-parse", "HEAD:" + root), release, tree);
  const tag = extensionVersion(plan, pin);
  console.log(
    JSON.stringify({
      previous: plan.previous,
      tag,
      core: release.tag_name,
      sha,
      pin: pin ?? "unchanged",
    }),
  );
  if (!tag) return;
  scope(repo, plan.previous);
  assert(
    !api(repo, "pulls?state=open&base=main&per_page=100").some(
      (pr) => pr.head.repo?.full_name === repo && pr.head.ref.startsWith("release/"),
    ),
    "Finish the open manual release first",
  );
  if (mode === "plan") {
    output("tag", tag);
    output("pin", pin ?? "");
    return;
  }
  assert.equal(tag, process.env.TAG);
  assert.equal(pin ?? "", process.env.PIN);
  git("switch", "-c", "release/" + tag);
  execFileSync(process.execPath, ["scripts/release/prepare.mjs", ...(pin ? [pin] : [])], {
    stdio: "inherit",
  });
  stage(
    repo,
    tag,
    [plan.path, "CHANGELOG.md"],
    (path) => !!pin && (path === metadata || path.startsWith(root + "/")),
    () => {
      assert.deepEqual(JSON.parse(readFileSync(plan.path)), {
        ...manifest,
        version: tag.slice(1),
        afxSkillsPin: pin ?? manifest.afxSkillsPin,
      });
      assert.equal(
        git("rev-parse", git("write-tree") + ":" + root),
        tree,
        "Vendored core differs from the stable upstream release",
      );
    },
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await run(process.argv[2]);
