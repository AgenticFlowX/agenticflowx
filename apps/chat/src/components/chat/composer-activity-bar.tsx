/**
 * Composer activity strip above the composer input. It renders only while a
 * turn or a local shell command is running, and shows the current phase and
 * elapsed time so a slow turn is distinguishable from a stuck one.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-FILES]
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-FOOTER]
 */
import { memo, useEffect, useState } from "react";

import type { ChatToolView } from "@afx/shared";

import { toolDescriptor } from "../../lib/tool-descriptor";

export interface ComposerActivityBarProps {
  thinking: string | null;
  isStreaming: boolean;
  isSystemCommand: boolean;
  /** Tool currently running in the active turn, if any. */
  activeTool?: ChatToolView | null;
}

/** Formats elapsed milliseconds as `12s` or `3m 05s`. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}

/** Elapsed time since mount; mounted only while a turn is streaming. */
function ElapsedTime() {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const label = formatElapsed(now - startedAt);
  return (
    <span
      className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-muted-foreground/70"
      aria-label={`Elapsed ${label}`}
    >
      {label}
    </span>
  );
}

export const ComposerActivityBar = memo(function ComposerActivityBar({
  thinking,
  isStreaming,
  isSystemCommand,
  activeTool,
}: ComposerActivityBarProps) {
  if (!isStreaming && !isSystemCommand) return null;

  const tool = isStreaming && activeTool ? toolDescriptor(activeTool) : null;
  const phase = tool ? "running" : "thinking";
  const preview =
    isStreaming && !tool && thinking
      ? thinking.length > 120
        ? thinking.slice(0, 120) + "…"
        : thinking
      : null;

  return (
    <div className="shrink-0 border-t bg-muted/30 px-3 py-1.5" data-testid="composer-activity-bar">
      <div className="flex min-w-0 items-center gap-1.5">
        {isSystemCommand && !isStreaming ? (
          <>
            <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-amber-500">
              Shell
            </span>
            <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground/50">
              local execution
            </span>
          </>
        ) : (
          <>
            <span className="inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-afx-brand" />
            <span className="inline-flex shrink-0 items-baseline font-mono text-[10px] uppercase tracking-[0.14em]">
              <span className="afx-thinking-word bg-gradient-to-r from-afx-brand via-afx-brand-soft to-foreground bg-clip-text text-transparent">
                {phase}
              </span>
              <span aria-hidden className="ml-0.5 inline-flex w-3 text-afx-brand-soft">
                <span className="afx-thinking-dot">.</span>
                <span className="afx-thinking-dot">.</span>
                <span className="afx-thinking-dot">.</span>
              </span>
            </span>
            {tool ? (
              <span
                className="min-w-0 truncate font-mono text-[10px] text-muted-foreground"
                title={tool.target}
              >
                {tool.action}
                {tool.target ? ` ${tool.target}` : ""}
              </span>
            ) : null}
            <ElapsedTime />
          </>
        )}
      </div>
      {preview && (
        <p className="mt-0.5 truncate pl-3 font-serif text-[11px] italic text-muted-foreground">
          {preview}
        </p>
      )}
    </div>
  );
});
