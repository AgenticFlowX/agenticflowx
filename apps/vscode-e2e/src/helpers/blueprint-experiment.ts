/**
 * Turns the experimental Blueprint setting on for a real-host suite and restores
 * the previous value afterwards. Blueprint is off by default.
 *
 * @see docs/specs/231-app-vscode-blueprint/spec.md [FR-23]
 * @see docs/specs/420-dx-testing/design.md [DES-TEST]
 */
import * as vscode from "vscode";

export function enableBlueprintForSuite(): void {
  let previous: boolean | undefined;
  suiteSetup(async () => {
    const config = vscode.workspace.getConfiguration("afx");
    previous = config.inspect<boolean>("experimental.blueprint")?.globalValue;
    await config.update("experimental.blueprint", true, vscode.ConfigurationTarget.Global);
  });
  suiteTeardown(async () => {
    await vscode.workspace
      .getConfiguration("afx")
      .update("experimental.blueprint", previous, vscode.ConfigurationTarget.Global);
  });
}
