# Release the extension

The extension bundles the core skills from a published AFX tag. The extension version is independent of both the workspace version and the upstream version.

## Automatic release

Set the repository variable `AFX_AUTO_RELEASE` to `enabled` to authorise publication from main. Set it to `off` to pause new runs and inspect any in-flight promotion separately. Leave the separate manual override `AFX_PUBLISH` off.

1. Merge the source PR with a Conventional Commit title. A breaking change, feature or fix selects a major, minor or patch bump. Performance improvements also select patch. Maintenance alone skips publication.
2. On main updates and twice an hour, Actions compares the latest stable AFX core tree with the bundled tree. A changed compatible core can independently trigger a release. Changes confined to optional packs need no extension update. A new core major, incompatible Blueprint or unexpected bundle inventory requires review.
3. Actions stages a version-only commit on a temporary branch. It verifies the exact revision through Code QA and CodeQL, builds one VSIX and exercises fresh installation and upgrade in disposable profiles. A stale base or a failed job stops promotion.
4. The publisher atomically advances main and creates the annotated tag, verifies the GitHub assets and sends the same package to the two existing trusted environments. It removes the temporary branch after qualification and promotion. A merge during the build causes the stale candidate to stop.

Use **Publish extension → preview** to inspect the plan or **rehearse** to dispatch the checks and test a package on current main without publishing. A rehearsal package cannot replace a tagged release. Scheduled runs can be delayed. The repositories do not share credentials.

### Check a pending AFX update

Open the **plan** job in a hosted preview. Compare `core` and `sha` with the published AFX tag and commit. A version in `pin` identifies the core to bundle, while `tag` is the proposed extension release. If `pin` is `unchanged` and `tag` is `null`, there is nothing to publish.

The local planner reads extension history only. If a preview shows a pending pin, check for an active **Publish extension** run before intervening. The next scheduled run or merge to main will check the upstream release again. Leave the version and vendored skills to the publisher.

## Manual fallback

Pause automatic releases first. Use a clean worktree with full history, Node 22, the pinned pnpm and an authenticated GitHub CLI.

### Review the proposal

1. Run `node scripts/release/plan.mjs` from current main. Inspect the winning change and ignored titles. A maintenance-only range has no release unless you explicitly select a new core pin.
2. Create `release/vX.Y.Z` at that revision. Run `node scripts/release/prepare.mjs` on it. To adopt a published core release, pass its tag as the argument. A new minor series starts at patch zero even if the pinned core has already shipped a patch. An explicit minor core upgrade takes precedence over a patch-only extension fix. Clear any development override of `AFX_REF` first.
3. Review the root changelog and the version, pin and generated skills under `apps/vscode`. Keep QA optional. Run the release tests and the usual verification hooks. Push the branch and run `node scripts/release/propose.mjs` to open or locate one PR titled `chore(release): vX.Y.Z`. Update the same PR for corrections.
4. A maintainer checks the diff and squash merges the reviewed proposal. For a correction after main advances, merge the tested main into the proposal as its final parent and review the entire resulting diff again. Wait for Code QA and CodeQL on that exact main revision. Replan if main advances.

### Build and promote

Use **Actions → Publish extension** on main. Keep the repository variable `AFX_PUBLISH` off by default. Configure GitHub environments `visual-studio-marketplace` and `open-vsx` for the main branch only. On both registries, restrict trust to `AgenticFlowX/agenticflowx`, workflow `publish-stores.yml` and the corresponding environment. Use [Microsoft trusted publishing](https://code.visualstudio.com/api/working-with-extensions/publishing-extension) and [Open VSX trusted publishers](https://github.com/eclipse-openvsx/openvsx/wiki/Trusted-Publishing).

1. Choose **dry-run**. Download `verified-vsix` before it expires after 14 days. Verify `SHA256SUMS` against the run summary and inspect `release.json`. Install that file in a disposable editor profile and upgrade another from the previous stable package. Check activation and core skill discovery.
2. Set `AFX_PUBLISH` to `live` for the authorised deployment. Choose **publish**, supplying the successful dry-run ID and the verified SHA-256. The workflow creates an annotated tag, checks the draft download, publishes GitHub and submits the same file to each store.
3. Inspect both store results. Download and test the listed packages. Set the switch back to `off`. Disabling the switch prevents new promotions. Inspect running jobs separately.

## Recover without rebuilding

For an interrupted GitHub write, use **publish** with the original run ID and digest while the tagged commit is still main. For automatic releases this requires the original successful candidate job and checks on the tagged version commit. Set `AFX_PUBLISH` to `live` only for the authorised recovery and turn it off afterwards. Existing assets must match. If the candidate expires before tagging, repeat qualification. After tagging, recover the original files from the verified backup or draft. Never move a tag or replace an asset.

After a timeout, inspect the publisher dashboard for a pending scan or rejected submission. Wait for processing to settle. A store can already serve the new VSIX while still listing the previous version. A matching download skips submission and the job waits up to about 21 minutes between checks in total. Verification requires the listing and download to agree.

If the publisher confirms a destination is missing, select only that store and supply the original digest. A mismatch requires investigation and a reviewed higher patch. For manual recovery, verify the GitHub download against the original receipt, upload only the missing file, then reconcile the listing. Keep the previous stable VSIX for offline rollback.
