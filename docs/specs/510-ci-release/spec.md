---
afx: true
type: SPEC
status: Living
owner: "@rixrix"
version: "1.2"
created_at: "2026-04-26T04:32:48.000Z"
updated_at: "2026-12-27T08:29:42.000Z"
tags: [ci, release, changelog, semver, changelogen]
depends_on: [310-infra-build]
---

# CI Release — Product Specification

## Requirements

- **FR-1** Preview the next stable version from reachable release history without modifying the checkout. Read the extension manifest, never the workspace version.
- **FR-2** Prepare one generated revision after a maintainer merge or a compatible released core update. Restrict its changes to the manifest version, optional released skills pin and matching core resources, and the root changelog. Preserve the manual release PR path.
- **FR-3** Verify the exact maintainer merge, main revision, Code QA jobs and CodeQL before handing off to [publication](../520-ci-publish/spec.md).
- **FR-4** Breaking changes win over features, which win over fixes and performance improvements. Maintenance and plain reverts alone produce no release. A reviewed update to released core skills can align the extension with a newer upstream version.
- **FR-5** Local preview reports eligible changes and ignored titles. Preserve curated notes and previous sections.

## Constraints

Keep the public extension ID stable. Automatic promotion requires repository opt-in and successful checks on the generated commit. A PR head, title or tag alone cannot authorise publication. Use the [maintainer runbook](../../releasing.md).
