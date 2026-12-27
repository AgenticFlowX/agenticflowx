// @see docs/specs/520-ci-publish/spec.md [FR-1]
import * as assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";

import * as vscode from "vscode";

export async function run(): Promise<void> {
  const root = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  assert.ok(root);
  const expected = JSON.parse(readFileSync(join(root, "expected.json"), "utf8")) as {
    directory: string;
    version: string;
    pin: string;
  };
  const extension = vscode.extensions.getExtension("agenticflowx.agenticflowx");
  assert.ok(
    extension &&
      realpathSync(extension.extensionPath).startsWith(realpathSync(expected.directory) + sep),
  );
  const pkg = extension.packageJSON as { version: string; afxSkillsPin: string };
  assert.equal(pkg.version, expected.version);
  assert.equal(pkg.afxSkillsPin, expected.pin);
  await extension.activate();
  assert.ok(extension.isActive);
  const commands = await vscode.commands.getCommands(true);
  assert.ok(commands.includes("afx.openSidebar"));
  assert.ok(commands.includes("afx.action.specReview"));
  await vscode.commands.executeCommand("afx.openSidebar");
}
