/**
 * Groups consecutive tool calls in a turn and summarizes them, so command and
 * file-operation traces collapse into one row instead of a stack of cards.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-4]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-TOOLS]
 */
import type { ChatToolView } from "@afx/shared";

export type ToolKind = "command" | "edit" | "read" | "search" | "list" | "input" | "other";

/** Classifies a tool by name, using the same rules as the tool descriptor labels. */
export function toolKind(tool: Pick<ChatToolView, "toolName">): ToolKind {
  const name = tool.toolName.toLowerCase();
  if (
    name.includes("edit") ||
    name.includes("write") ||
    name.includes("patch") ||
    name.includes("replace")
  )
    return "edit";
  if (name === "bash" || name.includes("command") || name.includes("exec")) return "command";
  if (name.includes("search") || name.includes("grep")) return "search";
  if (
    name.includes("list") ||
    name.includes("find") ||
    name.includes("ls") ||
    name.includes("tree")
  )
    return "list";
  if (name.includes("read") || /\bfile\b/.test(name) || name.endsWith("_file")) return "read";
  if (name.includes("ask") || name.includes("question")) return "input";
  return "other";
}

const KIND_LABELS: Record<ToolKind, [singular: string, plural: string]> = {
  command: ["command", "commands"],
  edit: ["edit", "edits"],
  read: ["read", "reads"],
  search: ["search", "searches"],
  list: ["listing", "listings"],
  input: ["question", "questions"],
  other: ["other", "other"],
};

const KIND_ORDER: readonly ToolKind[] = [
  "command",
  "edit",
  "read",
  "search",
  "list",
  "input",
  "other",
];

export interface ToolRunSummary {
  total: number;
  running: number;
  failed: number;
  /** e.g. "4 commands · 2 edits" in a stable kind order. */
  breakdown: string;
  /** Latest running tool, used to show progress while the run is collapsed. */
  activeTool?: ChatToolView;
}

export function summarizeToolRun(tools: readonly ChatToolView[]): ToolRunSummary {
  const counts = new Map<ToolKind, number>();
  let running = 0;
  let failed = 0;
  let activeTool: ChatToolView | undefined;
  for (const tool of tools) {
    const kind = toolKind(tool);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
    if (tool.status === "running") {
      running += 1;
      activeTool = tool;
    } else if (tool.status === "error") failed += 1;
  }
  const breakdown = KIND_ORDER.filter((kind) => counts.has(kind))
    .map((kind) => {
      const count = counts.get(kind) ?? 0;
      const [one, many] = KIND_LABELS[kind];
      return `${count} ${count === 1 ? one : many}`;
    })
    .join(" · ");
  return { total: tools.length, running, failed, breakdown, activeTool };
}

/**
 * A run collapses when it is a command trace or more than one call. A single
 * read/edit/search stays an ordinary row because it is already one line.
 */
export function shouldGroupToolRun(tools: readonly ChatToolView[]): boolean {
  if (tools.length > 1) return true;
  const only = tools[0];
  return only != null && toolKind(only) === "command";
}

const PATH_KEYS = ["path", "filePath", "file_path", "notebook_path"] as const;

/** Workspace path a file tool targets, when its arguments name one. */
export function toolFilePath(tool: ChatToolView): string | undefined {
  const kind = toolKind(tool);
  if (kind !== "edit" && kind !== "read") return undefined;
  for (const key of PATH_KEYS) {
    const value = tool.args?.[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return undefined;
}

export interface EditLineStats {
  added: number;
  removed: number;
}

function lines(text: string): string[] {
  if (text.length === 0) return [];
  return text.replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
}

/** Counts lines present in one side but not the other (multiset difference). */
function lineDelta(before: string, after: string): EditLineStats {
  const remaining = new Map<string, number>();
  for (const line of lines(before)) remaining.set(line, (remaining.get(line) ?? 0) + 1);
  let added = 0;
  for (const line of lines(after)) {
    const count = remaining.get(line) ?? 0;
    if (count > 0) remaining.set(line, count - 1);
    else added += 1;
  }
  let removed = 0;
  for (const count of remaining.values()) removed += count;
  return { added, removed };
}

function readString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

/**
 * Approximate added/removed line counts from an edit or write tool's arguments.
 * Returns undefined when the arguments do not carry replacement text.
 */
export function editLineStats(tool: ChatToolView): EditLineStats | undefined {
  if (toolKind(tool) !== "edit" || !tool.args) return undefined;
  const args = tool.args;
  const pairs: Array<[string, string]> = [];
  if (Array.isArray(args.edits)) {
    for (const edit of args.edits) {
      if (!edit || typeof edit !== "object") continue;
      const record = edit as Record<string, unknown>;
      const before = readString(record.oldText) ?? readString(record.old_string);
      const after = readString(record.newText) ?? readString(record.new_string);
      if (before != null && after != null) pairs.push([before, after]);
    }
  } else {
    const before = readString(args.oldText) ?? readString(args.old_string);
    const after = readString(args.newText) ?? readString(args.new_string);
    if (before != null && after != null) pairs.push([before, after]);
    else {
      const content = readString(args.content);
      if (content != null) pairs.push(["", content]);
    }
  }
  if (pairs.length === 0) return undefined;
  return pairs.reduce<EditLineStats>(
    (total, [before, after]) => {
      const delta = lineDelta(before, after);
      return { added: total.added + delta.added, removed: total.removed + delta.removed };
    },
    { added: 0, removed: 0 },
  );
}
