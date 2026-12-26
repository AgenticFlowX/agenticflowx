# AFX Blueprint Context Across Workflows

Use this policy when the host supplies an AFX Blueprint execution context. The canonical portable files are `blueprint.json`, the configured trace store (normally `traces/links.json`), Sprint/spec artifacts, and evidence beneath the declared artifact root. The code checkout and artifact root may be unrelated repositories.

## Context

The host may provide `AFX_BLUEPRINT_CONTEXT_JSON` with:

- `blueprintId`, `repositoryId`, and checkout/session identity
- `codeRoot` and `artifactRoot`
- `sprintId` and optional `taskId`
- `blueprintRevision`
- `tracePolicy: { "mode": "external", "version": 1 }`

Treat the host-provided context as explicit only after checking that both roots are accessible, `blueprint.json` matches the Blueprint/repository IDs, any selected Sprint is under the manifest's configured Sprint root, and trace policy version 1 is supported. Never infer a missing artifact root from the code root and never select the first workspace folder as a fallback.

## Write policy

- Run source changes and project commands with `codeRoot` as the working directory.
- Read and update Sprint, journal, decision, trace and evidence artifacts only under `artifactRoot` using the paths declared in `blueprint.json`.
- In external mode, record source-to-artifact associations in the configured Blueprint trace store. Do not add inline `@see`, AFX documents, `.afx` configuration, agent instructions or ignore-file entries to the code checkout unless the user separately asks for in-repository mode.
- Apply expected-revision and dirty-document checks before artifact writes. If required artifact persistence fails, stop completion and retain the last committed artifact revision.
- Do not delete or rewrite user changes when a completion diff reveals unexpected AFX markers. Report the affected paths for review.

## Verification

Verification accepts external trace links as backlinks for the selected task. It must validate repository ID, root-relative source path, target artifact path/anchor and current binding. A link is traceability evidence, not proof that behavior passes. Record command evidence against actual code and artifact revisions; keep Agent and Human evidence separate.

If repository instructions mandate inline annotations and conflict with external mode, stop before coding and ask for an explicit policy decision. A prompt or environment variable does not override repository instructions.

## Model and repository movement

The v2 manifest declares `modelIndex`, `modelRevisions` and `evolution`. Load the index and validate the immutable snapshot hash before using component/flow descriptions. These observations are evidence, not authored requirements. Verify relevant source hashes against the bound checkout; stale/unknown observations must be labeled. Do not fetch a document's `$schema` URL; use the bundled canonical schema. v1 has no semantic model and remains supported for its core traceability.

Before writing shared artifacts acquire `.afx-blueprint.lock` by exclusive directory creation, record the writer identity, reread expected revisions inside the lock, and release it in a finally path. A preexisting lock or `.afx-blueprint-transaction.json` blocks mutations; do not steal/delete it. Use temporary files and atomic replacement; immutable model/evidence records are append-only. Preserve unsupported fields/versions by refusing the write, never by dropping data.

After coding, inspect the code diff for accidental AFX scaffolding or trace-only annotations. Add authorized task source-to-artifact mappings to the external trace store, retaining stable link IDs and provenance. Record real test results separately from source observations. Changed code makes relevant model claims stale; recommend explicit Inspect and Save Blueprint Model Revision. Do not silently call Pi, rewrite authored intent, retarget ambiguous symbols, or mark Human acceptance.

## CLI context loading

Use the full AFX checkout/archive (the single downloaded installer script has no offline validator):

```bash
export AFX_BLUEPRINT_CONTEXT_JSON="$(./afx-cli context --blueprint /private/planning/app --code-root /workspace/app --sprint audio-fix --json)"
```

Omit `--sprint` for research/spec operations without an active work item; task execution requires a selected Sprint. Multi-repository manifests require `--repository <UUID>`. Optional `--task <N.N>` must exist in the selected Sprint. The command validates the bundled schema, identities, containment, model hash and current artifact revision. It does not inspect source freshness or grant write capability: the receiving agent must revalidate relevant source hashes, check access and follow the external write policy. Missing Node/helper/contract assets and malformed/future data fail before installer dispatch; no target files are created.
