// Use a maintainer's GitHub CLI session so PR checks run under normal branch policy.
// @see docs/specs/510-ci-release/spec.md [FR-2]
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

import { api, gh, main, repo } from "./gate.mjs";
import { manifest, tag } from "./package.mjs";
import { extensionVersion, git, preview } from "./plan.mjs";

export function propose(pulls, head, create) {
  const open = pulls.filter(
    (p) => p.head.repo?.full_name === repo && p.head.ref.startsWith("release/"),
  );
  if (!open.length) return create();
  assert.equal(open.length, 1);
  const [pr] = open;
  assert.equal(pr.head.ref, "release/" + tag, "Finish the existing release PR first");
  assert.equal(pr.head.sha, head, "Push the reviewed branch first");
  assert.equal(pr.title, "chore(release): " + tag);
  return pr.html_url;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const base = main();
  const branch = "release/" + tag;
  const head = git("rev-parse", "HEAD");
  assert.equal(git("branch", "--show-current"), branch);
  assert.equal(git("status", "--porcelain"), "");
  assert.equal(git("merge-base", base, head), base);
  assert.equal(api("commits/" + branch).sha, head);
  const { previous, next } = preview(base);
  const pin = manifest.afxSkillsPin;
  const before = JSON.parse(git("show", base + ":apps/vscode/package.json"));
  assert.equal(
    extensionVersion({ previous, next }, before.afxSkillsPin === pin ? undefined : pin),
    tag,
  );
  const body = [
    "Update the extension from " + previous + " to " + tag + " on " + base + ".",
    "Bundle core skills from [AFX " +
      pin +
      "](https://github.com/AgenticFlowX/afx/releases/tag/" +
      pin +
      "). The QA pack remains optional.",
    "Review the changelog and generated resources. Squash merge after checks pass.",
    "Pending after merge: qualify the exact main revision, install and upgrade the candidate, and verify GitHub, Visual Studio Marketplace and Open VSX.",
  ].join("\n\n");
  console.log(
    propose(api("pulls?state=open&base=main&per_page=100"), head, () =>
      gh(
        "pr",
        "create",
        "-R",
        repo,
        "--base",
        "main",
        "--head",
        branch,
        "--title",
        "chore(release): " + tag,
        "--body",
        body,
      ),
    ),
  );
}
