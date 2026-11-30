import { describe, expect, it } from "vitest";

import type { ChatToolView } from "@afx/shared";

import {
  editLineStats,
  shouldGroupToolRun,
  summarizeToolRun,
  toolFilePath,
  toolKind,
} from "./tool-runs";

function tool(
  toolName: string,
  status: ChatToolView["status"] = "ok",
  args?: Record<string, unknown>,
): ChatToolView {
  return { toolCallId: `${toolName}-${Math.random()}`, toolName, status, args };
}

describe("tool runs", () => {
  it("classifies tools the same way as the timeline labels", () => {
    expect(toolKind(tool("bash"))).toBe("command");
    expect(toolKind(tool("edit"))).toBe("edit");
    expect(toolKind(tool("write"))).toBe("edit");
    expect(toolKind(tool("read"))).toBe("read");
    expect(toolKind(tool("grep"))).toBe("search");
    expect(toolKind(tool("ls"))).toBe("list");
    expect(toolKind(tool("custom_tool"))).toBe("other");
  });

  it("groups command traces and multi-call runs but leaves a single file read alone", () => {
    expect(shouldGroupToolRun([tool("bash")])).toBe(true);
    expect(shouldGroupToolRun([tool("read"), tool("read")])).toBe(true);
    expect(shouldGroupToolRun([tool("read")])).toBe(false);
    expect(shouldGroupToolRun([])).toBe(false);
  });

  it("summarizes counts, failures and the running call", () => {
    const running = tool("bash", "running", { command: "npm test" });
    const summary = summarizeToolRun([
      tool("bash"),
      tool("bash", "error"),
      tool("edit"),
      tool("edit"),
      tool("read"),
      running,
    ]);
    expect(summary).toMatchObject({ total: 6, running: 1, failed: 1, activeTool: running });
    expect(summary.breakdown).toBe("3 commands · 2 edits · 1 read");
  });

  it("finds file paths only for file tools", () => {
    expect(toolFilePath(tool("edit", "ok", { path: " src/a.ts " }))).toBe("src/a.ts");
    expect(toolFilePath(tool("read", "ok", { file_path: "b.md" }))).toBe("b.md");
    expect(toolFilePath(tool("bash", "ok", { path: "src" }))).toBeUndefined();
  });

  it("counts changed lines for Pi edits, legacy replacements and writes", () => {
    expect(
      editLineStats(
        tool("edit", "ok", {
          path: "a.ts",
          edits: [
            {
              oldText: "const a = 1;\nconst b = 2;",
              newText: "const a = 1;\nconst b = 3;\nconst c = 4;",
            },
            { oldText: "old", newText: "" },
          ],
        }),
      ),
    ).toEqual({ added: 2, removed: 2 });
    expect(
      editLineStats(tool("str_replace", "ok", { old_string: "x", new_string: "y\nz" })),
    ).toEqual({ added: 2, removed: 1 });
    expect(editLineStats(tool("write", "ok", { path: "n.md", content: "one\ntwo\n" }))).toEqual({
      added: 2,
      removed: 0,
    });
    expect(editLineStats(tool("edit", "ok", { path: "a.ts" }))).toBeUndefined();
    expect(editLineStats(tool("bash", "ok", { command: "ls" }))).toBeUndefined();
  });
});
