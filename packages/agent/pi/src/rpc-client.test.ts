/**
 * @see docs/specs/351-agent-pi/spec.md [FR-1]
 * @see docs/specs/351-agent-pi/design.md [DES-TEST]
 */
import { describe, expect, it } from "vitest";

import { createPiClient, shouldUseShellForBinary } from "./rpc-client";

describe("shouldUseShellForBinary", () => {
  it("uses the Windows shell for PATH-resolved command shims", () => {
    expect(shouldUseShellForBinary("pi", "win32")).toBe(true);
    expect(shouldUseShellForBinary("pi.cmd", "win32")).toBe(true);
    expect(shouldUseShellForBinary("pi.bat", "win32")).toBe(true);
  });

  it("does not use the shell for native executables or non-Windows platforms", () => {
    expect(shouldUseShellForBinary("pi.exe", "win32")).toBe(false);
    expect(shouldUseShellForBinary("pi", "darwin")).toBe(false);
    expect(shouldUseShellForBinary("pi", "linux")).toBe(false);
  });
});

describe("Pi input lifecycle", () => {
  it("rejects pending requests when the child closes stdin before exiting", async () => {
    const child = [
      'require("node:fs").closeSync(0)',
      'process.stderr.write("closed")',
      "setTimeout(() => process.exit(1), 3000)",
    ].join(";");
    const client = createPiClient({
      binaryPath: process.execPath,
      commandPrefixArgs: ["-e", child, "--"],
    });
    const ready = new Promise<void>((resolve) => {
      client.onStderr(() => {
        if (client.getStderr().includes("closed")) resolve();
      });
    });
    try {
      await client.start();
      await ready;
      const results = await Promise.allSettled([
        client.request({ type: "get_state" }),
        client.request({ type: "get_state" }),
      ]);
      for (const result of results) expect(result.status).toBe("rejected");
      expect(client.isRunning).toBe(false);
      await expect(client.request({ type: "get_state" })).rejects.toThrow();
    } finally {
      await client.dispose();
    }
  });
});
