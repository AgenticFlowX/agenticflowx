// @see docs/specs/520-ci-publish/spec.md [FR-1]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { file, manifest } from "./package.mjs";
import { stable } from "./plan.mjs";

const require = createRequire(resolve("apps/vscode-e2e/package.json"));
const {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
  runTests,
} = require("@vscode/test-electron");
const [prior, previousFile] = process.argv.slice(2);
assert(stable.test(prior) && prior !== "v" + manifest.version);
const exe = await downloadAndUnzipVSCode("1.105.0");
const cli = resolveCliPathFromVSCodeExecutablePath(exe);
for (const upgrade of [false, true]) {
  const dir = mkdtempSync(join(tmpdir(), "afx-install-"));
  try {
    const user = join(dir, "profile"),
      extensions = join(dir, "extensions"),
      harness = join(dir, "probe"),
      workspace = join(dir, "empty");
    for (const path of [join(user, "User"), extensions, harness, workspace])
      mkdirSync(path, { recursive: true });
    writeFileSync(
      join(harness, "package.json"),
      JSON.stringify({
        name: "probe",
        publisher: "fixture",
        version: "0.0.1",
        engines: { vscode: "^1.105.0" },
      }),
    );
    writeFileSync(
      join(user, "User/settings.json"),
      JSON.stringify({
        "telemetry.telemetryLevel": "off",
        "update.mode": "none",
        "extensions.autoUpdate": false,
        "afx.sdk.enabled": false,
        "afx.rpc.enabled": false,
        "afx.agentEphemeralSession": true,
        "afx.pi.projectTrust": "ignore",
      }),
    );
    const args = [
      "--user-data-dir=" + user,
      "--extensions-dir=" + extensions,
      "--disable-telemetry",
    ];
    const env = {
      PI_CODING_AGENT_DIR: join(dir, "pi"),
      PI_SKIP_VERSION_CHECK: "1",
      VSCODE_IPC_HOOK_CLI: "",
    };
    const call = (...extra) =>
      execFileSync(cli, [...args, ...extra], {
        timeout: 90000,
        encoding: "utf8",
        env: { ...process.env, ...env },
      });
    const install = (path, version) => {
      call("--install-extension", path, "--force");
      const installed = call("--list-extensions", "--show-versions").trim().split(/\r?\n/);
      assert(installed.includes("agenticflowx.agenticflowx@" + version));
    };
    if (upgrade) install(resolve(previousFile), prior.slice(1));
    install(resolve("bin", file), manifest.version);
    writeFileSync(
      join(workspace, "expected.json"),
      JSON.stringify({
        directory: extensions,
        version: manifest.version,
        pin: manifest.afxSkillsPin,
      }),
    );
    await runTests({
      vscodeExecutablePath: exe,
      extensionDevelopmentPath: harness,
      extensionTestsPath: resolve("apps/vscode-e2e/out/release-probe.js"),
      extensionTestsEnv: env,
      launchArgs: [
        workspace,
        ...args,
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-updates",
      ],
    });
    console.log(upgrade ? "Upgrade from " + prior : "Clean install", manifest.version, "passed");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
