/**
 * Tool event descriptors for chat timeline and history work-log rows.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-4]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-TOOLS]
 * @see docs/specs/213-app-chat-history/spec.md [FR-9]
 * @see docs/specs/213-app-chat-history/design.md [DES-DATA]
 */
import {
  CircleHelp,
  FileCode,
  FolderOpen,
  type LucideIcon,
  PencilLine,
  Search,
  Terminal,
  Wrench,
} from "lucide-react";

import type { ChatToolView } from "@afx/shared";

import { toolKind } from "./tool-runs";

/**
 * Derives the shared tool action/target labels used by message and History rows.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-4]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-TOOLS]
 * @see docs/specs/213-app-chat-history/spec.md [FR-9]
 */
export function toolDescriptor(tool: ChatToolView): {
  icon: LucideIcon;
  action: string;
  /** Short identifier for the timeline header — derived from the tool args. */
  target?: string;
} {
  // Header always uses the args-derived identifier (e.g. command, path, query).
  // The tool result lives in `tool.summary` and is rendered as an expandable
  // body below, never inline in the header.
  const target = toolDetail(tool.args);
  const running = tool.status === "running";

  switch (toolKind(tool)) {
    case "edit":
      return { icon: PencilLine, action: running ? "Editing" : "Edited", target };
    case "command":
      return { icon: Terminal, action: running ? "Running command" : "Ran command", target };
    case "search":
      return { icon: Search, action: running ? "Searching" : "Searched", target };
    case "list":
      return { icon: FolderOpen, action: running ? "Listing" : "Listed", target };
    case "read":
      return { icon: FileCode, action: running ? "Reading" : "Read", target };
    case "input":
      return { icon: CircleHelp, action: running ? "Asking input" : "Got input", target };
    case "other":
      break;
  }
  return { icon: Wrench, action: tool.toolName, target };
}

function toolDetail(args?: Record<string, unknown>): string | undefined {
  if (!args) return undefined;
  const value = args.command ?? args.path ?? args.pattern ?? args.query ?? args.filePath;
  if (typeof value !== "string" || value.length === 0) return undefined;
  return value.length > 56 ? `${value.slice(0, 56)}…` : value;
}
