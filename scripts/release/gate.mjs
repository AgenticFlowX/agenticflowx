// Manual releases require a merged release PR. Recovery also accepts an already
// tagged automation commit with successful qualification on its exact revision.
// @see docs/specs/510-ci-release/spec.md [FR-2]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { metadata } from "./blueprint.mjs";
import { manifest, tag } from "./package.mjs";
import { extensionVersion, git, preview, stable } from "./plan.mjs";

export const repo = "AgenticFlowX/agenticflowx";
export const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
export const api = (path) => JSON.parse(gh("api", "repos/" + repo + "/" + path));
export const main = () => api("commits/main").sha;

export function validatePR(pr, sha, base, head, paths) {
  assert(
    pr.merged &&
      pr.merge_commit_sha === sha &&
      pr.base.ref === "main" &&
      pr.base.repo.full_name === repo,
  );
  assert(
    pr.head.repo.full_name === repo && pr.head.sha === head && pr.head.ref === "release/" + tag,
  );
  assert(pr.title === "chore(release): " + tag && pr.base.sha === base);
  validateReleaseFiles(paths);
}
function validateReleaseFiles(paths) {
  assert(paths.includes("apps/vscode/package.json") && paths.includes("CHANGELOG.md"));
  for (const path of paths)
    assert(
      ["apps/vscode/package.json", "CHANGELOG.md", metadata].includes(path) ||
        path.startsWith("apps/vscode/resources/skills/agenticflowx/"),
      path,
    );
}
export function checkJobs(jobs, required) {
  for (const name of required)
    assert(
      jobs.some((job) => job.name === name && job.conclusion === "success"),
      name,
    );
}
export function validateSquash(candidate, base, tree) {
  // A corrected release branch may merge current main as its final parent.
  assert([1, 2].includes(candidate.parents.length));
  assert.equal(
    candidate.parents.at(-1).sha,
    base,
    "Release must include tested main as its last parent",
  );
  assert.equal(candidate.tree.sha, tree, "Squash changed the reviewed tree");
  return candidate.sha;
}
export const requiredWorkflows = {
  "code-qa": [
    "Lint",
    "Type check",
    "Skills drift",
    "Unit tests + coverage",
    "Bundle size",
    "E2E — Sidebar webview (Playwright)",
    "E2E — Extension host (ubuntu-latest)",
    "E2E — Extension host (windows-latest)",
    "Secret scan (gitleaks)",
    "Supply chain (audit + licenses)",
    "OSV-Scanner (lockfile vulnerabilities)",
    "actionlint (workflow YAML)",
  ],
  codeql: ["CodeQL (JavaScript/TypeScript)"],
};
export function gate() {
  const sha = git("rev-parse", "HEAD");
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_REF, "refs/heads/main");
  assert.equal(main(), sha);
  const [base, ...extra] = git("show", "-s", "--format=%P", sha).split(" ");
  assert(base && !extra.length, "Expected a squash commit");
  const prs = api("commits/" + sha + "/pulls").filter((p) => p.merge_commit_sha === sha);
  const recovering =
    prs.length === 0 &&
    ["publish", "visual-studio-marketplace", "open-vsx"].includes(process.env.MODE);
  if (recovering) {
    assert.equal(git("cat-file", "-t", tag), "tag");
    assert.equal(git("rev-parse", tag + "^{commit}"), sha);
    assert.equal(git("show", "-s", "--format=%s", sha), "chore(release): " + tag);
    assert.equal(api("commits/" + sha).committer?.login, "github-actions[bot]");
    validateReleaseFiles(git("diff", "--name-only", base, sha).split("\n"));
    appendFileSync(process.env.GITHUB_OUTPUT, "recovery=" + base + "\n");
  } else {
    assert.equal(prs.length, 1);
    const pr = api("pulls/" + prs[0].number);
    const head = validateSquash(
      api("git/commits/" + pr.head.sha),
      base,
      git("rev-parse", sha + "^{tree}"),
    );
    validatePR(pr, sha, base, head, git("diff", "--name-only", base, sha).split("\n"));
    const merger = pr.merged_by.login;
    assert(
      ["admin", "maintain"].includes(api("collaborators/" + merger + "/permission").role_name),
      "Maintainer merge required",
    );
  }
  const before = JSON.parse(git("show", base + ":apps/vscode/package.json"));
  const plan = preview(base);
  const latest = api("releases/latest").tag_name;
  assert([plan.previous, tag].includes(latest), "Unexpected release history");
  const pin = manifest.afxSkillsPin;
  assert(stable.test(pin) && !process.env.AFX_REF);
  const original = JSON.parse(git("show", base + ":" + metadata));
  assert.deepEqual(JSON.parse(git("show", sha + ":" + metadata)), {
    ...original,
    publication: pin,
  });
  const update = before.afxSkillsPin !== pin;
  assert.deepEqual({ ...before, version: manifest.version, afxSkillsPin: pin }, manifest);
  if (update) {
    const release = JSON.parse(gh("api", "repos/AgenticFlowX/afx/releases/tags/" + pin));
    assert(!release.draft && !release.prerelease && release.tag_name === pin);
  }
  assert.equal(extensionVersion(plan, update ? pin : undefined), tag, "Version mismatch");
  const filter = recovering ? "event=workflow_dispatch" : "event=push&branch=main";
  const runs = api("actions/runs?" + filter + "&head_sha=" + sha).workflow_runs;
  const checks = [];
  for (const [workflow, required] of Object.entries(requiredWorkflows)) {
    const run = runs.find(
      (r) =>
        r.path === ".github/workflows/" + workflow + ".yml" &&
        r.head_sha === sha &&
        (!recovering || /^automation\/release-\d+-\d+$/.test(r.head_branch)) &&
        r.head_repository.full_name === repo,
    );
    assert(run?.conclusion === "success", workflow + " incomplete");
    checkJobs(api("actions/runs/" + run.id + "/jobs?per_page=100").jobs, required);
    checks.push(run.html_url);
  }
  appendFileSync(process.env.GITHUB_OUTPUT, "checks=" + checks.join(",") + "\n");
  console.log(tag, sha, checks);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) gate();
