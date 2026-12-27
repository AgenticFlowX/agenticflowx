// The extension host loads its own digest-pinned copy of the bundled Blueprint workflow.
// @see docs/specs/510-ci-release/spec.md [FR-2]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

export const hostDir = "resources/host-workflows/afx-blueprint/";
export const metadata = "apps/vscode/" + hostDir + "source.json";
export function provenance(before, bytes, core, pin) {
  assert(bytes.equals(core), "Blueprint changed. Review the host workflow separately.");
  assert.equal(before.sha256, createHash("sha256").update(bytes).digest("hex"));
  return { ...before, publication: pin };
}
