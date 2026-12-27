---
name: afx-release
description: Plan a release, follow the repository publisher and verify the published version
license: MIT
metadata:
  afx-owner: "@rix"
  afx-tags: "workflow,release,versioning,changelog,github"
  afx-argument-hint: "[patch|minor|major]"
---

# /afx-release

Use `/afx-release` to preview the next release or follow an authorised release through publication. The optional `patch`, `minor` and `major` arguments express the expected bump. With automation, compare the request against the planner before any write. Report a mismatch instead of forcing a version.

## Identify the publisher first

1. Inspect the target repository, branch, status, remotes, release instructions and workflows. Use the project's own process. An installed copy of this skill does not make the project an AFX publisher.
2. Check the latest stable tag, published release, open release PRs and active runs. Preserve unrelated changes. Stop on conflicting versions, missing history or ambiguous ownership.
3. For the AFX repositories, read `docs/releasing.md`. Check the repository variable `AFX_AUTO_RELEASE` and the relevant workflow. An inaccessible setting is unknown. If automation is paused or unknown, report the state and stay read-only unless the maintainer explicitly authorises recovery.
4. Keep a preview read-only. Confirm the repository, intended bump and publication scope before committing, merging or publishing. Reuse existing authorisation for the same scope.

## Release on merge

In a trusted full checkout, run `node scripts/release/plan.mjs` to inspect local history. The hosted **preview** on main includes the extension's upstream comparison. A **rehearse** run checks the current revision without publishing.

- A breaking change selects major, a feature selects minor, and a fix or performance improvement selects patch. The largest applicable bump wins. Maintenance alone selects no release. Never fabricate a fix or push an empty commit to force publication.
- For an authorised source PR, verify the Conventional Commit title, changelog and required checks. Follow the repository's merge policy. With automation enabled, the maintainer merge is the release decision. Leave version files, tags and publication to the workflow. Do not run a second publisher.
- **Release AFX** checks generated catalog and plugin versions. Watch the run for the exact merge and verify the resulting annotated tag and GitHub release against the qualified commit.
- **Publish extension** also checks published AFX core changes twice an hour. A compatible changed core can trigger its own release. Optional pack changes alone require no extension release. Verify the recorded pin and upstream commit. Compare the VSIX digest in the receipt with the GitHub asset and both marketplace downloads.

## Recovery and manual releases

If a check fails or main advances, inspect the run and current plan. Never move or delete an existing tag. For partial delivery, follow the repository recovery procedure using the original verified artifact. Check each store before retrying. Leave publishing settings unchanged without explicit authorisation.

For a separately authorised manual release, first verify that automatic writers are paused and no promotion is active. Follow the owning repository's documented procedure. For the AFX catalog, see `CONTRIBUTING.md`. Review the version in `skills.json`, the changelog and the output of `node scripts/build-plugins.mjs`. Include only approved files and respect hooks and branch protections.

Report the source commit, version, checks and release links. Distinguish a proposed version, a published tag and verified delivery. List any pending destinations or unresolved failures.
