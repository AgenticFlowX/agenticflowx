// Prepare the release diff in a dedicated maintainer branch. No pushes or tags.
// @see docs/specs/510-ci-release/spec.md [FR-2]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

import { hostDir, metadata, provenance } from "./blueprint.mjs";
import { gh, main } from "./gate.mjs";
import { extensionVersion, git, preview, stable } from "./plan.mjs";

const plan = preview();
const pin = process.argv[2];
const next = extensionVersion(plan, pin);
if (!next) {
  console.log("No eligible release");
  process.exit(0);
}
assert(stable.test(next) && !process.env.AFX_REF);
assert.equal(plan.path, "apps/vscode/package.json");
assert.equal(git("branch", "--show-current"), "release/" + next);
assert.equal(git("status", "--porcelain"), "");
assert.equal(plan.sha, main());
assert.equal(gh("release", "view", "--json", "tagName", "--jq", ".tagName"), plan.previous);
const pkg = JSON.parse(readFileSync(plan.path));
if (pin) {
  assert(stable.test(pin) && pin !== pkg.afxSkillsPin);
  const info = JSON.parse(
    gh("release", "view", pin, "-R", "AgenticFlowX/afx", "--json", "isDraft,isPrerelease,tagName"),
  );
  assert(!info.isDraft && !info.isPrerelease && info.tagName === pin);
  pkg.afxSkillsPin = pin;
}
assert(next.localeCompare(plan.previous, "en", { numeric: true }) > 0);
const notes = [];
if (pin)
  notes.push(
    "### Added\n\n- Bundle the core skills from [AFX " +
      pin +
      "](https://github.com/AgenticFlowX/afx/releases/tag/" +
      pin +
      "). The QA pack remains optional.",
  );
for (const group of new Set(plan.changes.map((c) => c.group))) {
  const entries = plan.changes.filter((c) => c.group === group).map((c) => "- " + c.title);
  notes.push("### " + group + "\n\n" + [...new Set(entries)].join("\n"));
}
const old = readFileSync("CHANGELOG.md", "utf8");
const index = old.indexOf("## [" + pkg.version + "]");
assert(index >= 0 && !old.includes("## [" + next.slice(1) + "]"));
const heading = "## [" + next.slice(1) + "] - " + new Date().toISOString().slice(0, 10);
const text = readFileSync(plan.path, "utf8");
writeFileSync(
  plan.path,
  text
    .replace('"version": "' + pkg.version + '"', '"version": "' + next.slice(1) + '"')
    .replace(/"afxSkillsPin": "[^"]+"/, '"afxSkillsPin": "' + pkg.afxSkillsPin + '"'),
);
writeFileSync(
  "CHANGELOG.md",
  old.slice(0, index) + [heading, ...notes, old.slice(index)].join("\n\n"),
);
if (pin) {
  execFileSync(process.execPath, ["apps/vscode/scripts/sync-skills.mjs"], { stdio: "inherit" });
  const updated = provenance(
    JSON.parse(readFileSync(metadata)),
    readFileSync("apps/vscode/" + hostDir + "SKILL.md"),
    readFileSync("apps/vscode/resources/skills/agenticflowx/afx-blueprint/SKILL.md"),
    pin,
  );
  writeFileSync(metadata, JSON.stringify(updated, null, 2) + "\n");
}
console.log(plan.sha, plan.previous, next, pkg.afxSkillsPin);
