---
afx: true
type: SPEC
status: Approved
owner: "@rixrix"
version: "1.3"
created_at: "2026-04-26T04:32:48.000Z"
updated_at: "2026-12-27T08:29:42.000Z"
tags: [ci, publish, vsix, licensing, third-party-notices]
depends_on: [510-ci-release]
---

# CI Publish — Product Specification

## Requirements

- **FR-1** Build one stable VSIX from a [qualified main revision](../510-ci-release/spec.md) with frozen dependencies. Verify publisher, extension ID, version, engine, released pin, core inventory and packaged files.
- **FR-2** Record the source, checks, upstream revision and digest. Tag the qualified revision and download and compare every draft asset before GitHub publication.
- **FR-3** Publish the verified GitHub VSIX through separate, main-only trusted environments. Report each store independently and reconcile before retrying. Never overwrite a tag or conflicting submission.
- **FR-4** Include LICENSE.txt, NOTICE and THIRD_PARTY_NOTICES.md. Reject stale inventory or missing legal files.

## Constraints

Rehearsals may dispatch checks but cannot publish. Dry runs have read-only repository access and no publisher identity. Automatic publication requires an explicit repository setting. Keep the manual live switch off outside authorised recovery. A store retry uses the same asset. See the [maintainer runbook](../../releasing.md).
