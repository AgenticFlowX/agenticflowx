/**
 * Conversation timeline event adapter and rows.
 *
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS] [DES-MESSAGES-EVENT-FLOW]
 * @see docs/specs/213-app-chat-history/spec.md [FR-15] [FR-16]
 * @see docs/specs/213-app-chat-history/design.md [DES-PERSISTENT-UI] [DES-PERSISTENT-FLOW]
 */
import {
  type ReactNode,
  type Ref,
  type RefObject,
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

import {
  AlertTriangle,
  BookOpenCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Info,
  Layers3,
  MoreHorizontal,
  PenLine,
  RotateCcw,
  Scissors,
  Settings,
  Terminal,
  UserRound,
  X,
} from "lucide-react";

import type { ChatMessageView, ChatTimelineItem, ChatToolView } from "@afx/shared";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@afx/ui/components/dropdown-menu";
import { cn } from "@afx/ui/lib/utils";

import {
  parseResultActions,
  stripLegacyUiActionBlocks,
  stripResultActionSections,
} from "../../lib/result-actions";
import {
  type SddGuideAction,
  type SddWorkflowGuide,
  deriveSddWorkflowGuide,
} from "../../lib/sdd-workflow-guide";
import type { SettingsOpenTarget } from "../../lib/settings-navigation";
import { toolDescriptor } from "../../lib/tool-descriptor";
import {
  editLineStats,
  shouldGroupToolRun,
  summarizeToolRun,
  toolFilePath,
} from "../../lib/tool-runs";
import { AfxLogoIcon } from "../afx-logo";
import { MarkdownMessage } from "../markdown-message";
import { OutputCard } from "../output-card";
import { ResultActions } from "../result-actions";

export interface ConversationNoteEventView {
  id: string;
  content: string;
  savedAt: number;
}

export interface ConversationCommandOutputView {
  requestId: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode?: number;
  error?: string;
  createdAt: number;
}

type TimelineEvent =
  | { id: string; kind: "user"; message: ChatMessageView }
  | { id: string; kind: "assistant"; message: ChatMessageView }
  | { id: string; kind: "error"; message: ChatMessageView }
  | { id: string; kind: "info"; message: ChatMessageView }
  | { id: string; kind: "tool"; tool: ChatToolView; createdAt: number }
  | {
      id: string;
      kind: "compaction";
      summary: string;
      tokensBefore: number;
      estimatedTokensAfter?: number;
      createdAt: number;
    }
  | { id: string; kind: "note"; content: string; savedAt: number }
  | {
      id: string;
      kind: "shell";
      command: string;
      stdout: string;
      stderr: string;
      exitCode?: number;
      error?: string;
      createdAt: number;
    };

type TurnEvent = Extract<
  TimelineEvent,
  { kind: "user" | "assistant" | "tool" | "shell" | "error" | "info" }
>;
type SystemEvent = Extract<TimelineEvent, { kind: "compaction" | "note" }>;

interface TimelineTurnGroup {
  kind: "turn";
  id: string;
  events: TurnEvent[];
}

interface TimelineSystemItem {
  kind: "system";
  id: string;
  event: SystemEvent;
}

type TimelineDayItem = TimelineTurnGroup | TimelineSystemItem;

interface TimelineDayGroup {
  id: string;
  dateKey: string;
  label: string;
  turnCount: number;
  items: TimelineDayItem[];
}

/**
 * Returns whether an assistant row has user-visible content worth rendering.
 * Empty non-streaming placeholders can be produced by thinking-only runtime phases;
 * suppressing them prevents long blank AFX history rows.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1] [FR-2]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENT-TIMELINE] [DES-MESSAGES-MOCKUP-THINKING]
 */
function hasVisibleAssistantMessage(message: ChatMessageView): boolean {
  return message.content.trim().length > 0;
}

/**
 * Converts a flat message list into a timeline of events.
 * Tools are placed before their parent assistant message.
 * Note and shell events are appended after messages, then sorted by timestamp.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1] [FR-2] [FR-4] [FR-6]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS] [DES-MESSAGES-EVENT-FLOW]
 * @see docs/specs/215-app-chat-notes/spec.md [FR-1] [FR-2]
 * @see docs/specs/215-app-chat-notes/design.md [DES-NOTES-MOCKUP-CHAT]
 */
/**
 * Id of the most recent assistant turn that changed SDD docs. The timeline SDD
 * guide card renders only under that turn, so it never stacks down the history.
 */
const LatestSddGuideContext = createContext<string | null>(null);
const TimelineReadOnlyContext = createContext(false);
const TimelineOpenFileContext = createContext<((path: string, line?: number) => void) | null>(null);
/** Error recovery: the latest error event id, its turn prompt and settings navigation. */
interface ErrorRecovery {
  latestErrorId: string | null;
  onRetry?: (prompt: string) => void;
  onOpenSettings?: (target?: SettingsOpenTarget) => void;
}
const ErrorRecoveryContext = createContext<ErrorRecovery>({ latestErrorId: null });
const TurnPromptContext = createContext<string | null>(null);

const PROVIDER_ERROR_PATTERN =
  /api[ _-]?key|unauthori[sz]ed|\b40[13]\b|forbidden|authenticat|credential|log ?in|sign ?in|quota|billing|insufficient|rate[ _-]?limit|\b429\b/i;

/** Whether an error message points at provider setup (keys, auth, quota, rate limits). */
export function isProviderError(text: string): boolean {
  return PROVIDER_ERROR_PATTERN.test(text);
}

export const ConversationTimeline = memo(function ConversationTimeline({
  messages,
  noteEvents,
  commandOutputs,
  readOnly = false,
  onSendCommand,
  onInsertCommand,
  onOpenPreview,
  onOpenWorkbench,
  onOpenFile,
  onOpenSettings,
}: {
  messages: ChatTimelineItem[];
  noteEvents: ConversationNoteEventView[];
  commandOutputs: ConversationCommandOutputView[];
  /** Persisted History uses the live timeline renderer without interactive workflow actions. */
  readOnly?: boolean;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
  /** Opens a workspace file from a tool row, optionally at a line. */
  onOpenFile?: (path: string, line?: number) => void;
  /** Opens AFX Settings, e.g. provider setup from an auth error. */
  onOpenSettings?: (target?: SettingsOpenTarget) => void;
}) {
  const events: TimelineEvent[] = [];
  for (const m of messages) {
    if (m.role === "user") {
      events.push({ id: m.id, kind: "user", message: m });
      continue;
    }
    // Compaction summary — rendered as a distinct system card.
    if (m.role === "compactionSummary") {
      const msg = m as unknown as {
        id: string;
        summary: string;
        tokensBefore: number;
        estimatedTokensAfter?: number;
        createdAt: number;
      };
      events.push({
        id: msg.id,
        kind: "compaction",
        summary: msg.summary,
        tokensBefore: msg.tokensBefore,
        estimatedTokensAfter: msg.estimatedTokensAfter,
        createdAt: msg.createdAt,
      });
      continue;
    }
    // Assistant: tools first within the assistant turn, but timestamped to the
    // parent assistant so sorting never moves them above the triggering user row.
    for (const t of m.tools ?? []) {
      events.push({ id: `${m.id}-${t.toolCallId}`, kind: "tool", tool: t, createdAt: m.createdAt });
    }
    if (!hasVisibleAssistantMessage(m)) continue;
    const isError = m.content.startsWith("⚠");
    const isInfo = m.content.startsWith("ℹ");
    events.push({
      id: m.id,
      kind: isError ? "error" : isInfo ? "info" : "assistant",
      message: m,
    });
  }
  for (const n of noteEvents) {
    events.push({ id: n.id, kind: "note", content: n.content, savedAt: n.savedAt });
  }
  for (const cmd of commandOutputs) {
    events.push({
      id: cmd.requestId,
      kind: "shell",
      command: cmd.command,
      stdout: cmd.stdout,
      stderr: cmd.stderr,
      exitCode: cmd.exitCode,
      error: cmd.error,
      createdAt: cmd.createdAt,
    });
  }

  const groups = buildTimelineGroups(events);

  // The SDD guide card belongs to the latest assistant turn that changed SDD
  // docs only — otherwise a card stacks under every historical SDD message.
  let latestSddGuideMessageId: string | null = null;
  for (const event of events) {
    if (
      !readOnly &&
      event.kind === "assistant" &&
      event.message.content &&
      deriveSddWorkflowGuide(event.message, []) != null
    ) {
      latestSddGuideMessageId = event.id;
    }
  }

  let lastTurnEvent: TimelineEvent | undefined;
  for (const event of events) {
    if (event.kind === "note" || event.kind === "compaction") continue;
    if (!lastTurnEvent || getEventTime(event) >= getEventTime(lastTurnEvent)) lastTurnEvent = event;
  }
  const errorRecovery: ErrorRecovery = {
    latestErrorId: lastTurnEvent?.kind === "error" ? lastTurnEvent.id : null,
    onRetry: readOnly ? undefined : onSendCommand,
    onOpenSettings: readOnly ? undefined : onOpenSettings,
  };

  const hasErrorEvent = events.some(
    (event) => event.kind === "error" || (event.kind === "shell" && Boolean(event.error)),
  );

  return (
    <TimelineReadOnlyContext.Provider value={readOnly}>
      <TimelineOpenFileContext.Provider value={readOnly ? null : (onOpenFile ?? null)}>
        <ErrorRecoveryContext.Provider value={errorRecovery}>
          <LatestSddGuideContext.Provider value={latestSddGuideMessageId}>
            {hasErrorEvent && !readOnly ? (
              <span role="alert" className="sr-only">
                Conversation contains an error event.
              </span>
            ) : null}
            <ol
              className="relative flex flex-col"
              role="log"
              aria-live={readOnly ? "off" : "polite"}
              aria-relevant="additions"
              aria-atomic="false"
            >
              {groups.map((group) => (
                <DayGroup
                  key={group.id}
                  group={group}
                  onSendCommand={onSendCommand}
                  onInsertCommand={onInsertCommand}
                  onOpenPreview={onOpenPreview}
                  onOpenWorkbench={onOpenWorkbench}
                />
              ))}
            </ol>
          </LatestSddGuideContext.Provider>
        </ErrorRecoveryContext.Provider>
      </TimelineOpenFileContext.Provider>
    </TimelineReadOnlyContext.Provider>
  );
});

/**
 * Groups flat events into day sections and conversational turns.
 * User events start a new turn; AFX/tool/shell events attach to the active turn.
 * Note and compaction rows stay standalone so timeline history never pretends
 * that system history came from either participant.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS] [DES-MESSAGES-EVENT-FLOW]
 */
function buildTimelineGroups(events: TimelineEvent[]): TimelineDayGroup[] {
  const sorted = events.slice().sort((a, b) => getEventTime(a) - getEventTime(b));
  const days: TimelineDayGroup[] = [];
  let currentDay: TimelineDayGroup | null = null;
  let currentTurn: TimelineTurnGroup | null = null;

  function ensureDay(event: TimelineEvent): TimelineDayGroup {
    const ts = getEventTime(event);
    const dateKey = formatDayKey(ts);
    if (currentDay?.dateKey === dateKey) return currentDay;
    currentDay = {
      id: `day-${dateKey}`,
      dateKey,
      label: formatDayLabel(ts),
      turnCount: 0,
      items: [],
    };
    days.push(currentDay);
    currentTurn = null;
    return currentDay;
  }

  function pushTurn(day: TimelineDayGroup, event: TurnEvent): TimelineTurnGroup {
    const turn: TimelineTurnGroup = {
      kind: "turn",
      id: `turn-${event.id}`,
      events: [event],
    };
    day.items.push(turn);
    day.turnCount += 1;
    return turn;
  }

  for (const event of sorted) {
    const day = ensureDay(event);
    if (event.kind === "note" || event.kind === "compaction") {
      day.items.push({ kind: "system", id: `system-${event.id}`, event });
      currentTurn = null;
      continue;
    }
    if (event.kind === "user" || !currentTurn) {
      currentTurn = pushTurn(day, event);
      continue;
    }
    currentTurn.events.push(event);
  }

  return days;
}

function getEventTime(event: TimelineEvent): number {
  switch (event.kind) {
    case "user":
    case "assistant":
    case "error":
    case "info":
      return event.message.createdAt;
    case "note":
      return event.savedAt;
    case "compaction":
      return event.createdAt;
    case "shell":
    case "tool":
      return event.createdAt;
  }
}

function formatDayKey(ts: number): string {
  const d = new Date(ts);
  const year = d.getFullYear();
  const month = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDayLabel(ts: number): string {
  const d = new Date(ts);
  const weekday = d.toLocaleDateString(undefined, { weekday: "short" }).toUpperCase();
  const month = d.toLocaleDateString(undefined, { month: "short" }).toUpperCase();
  return `${weekday}, ${d.getDate()} ${month}`;
}

function summarizePrompt(content: string): string {
  const normalized = normalizePrompt(content);
  return normalized.length > 220 ? `${normalized.slice(0, 220)}…` : normalized;
}

function normalizePrompt(content: string): string {
  return content.replace(/\s+/g, " ").trim();
}

function DayGroup({
  group,
  onSendCommand,
  onInsertCommand,
  onOpenPreview,
  onOpenWorkbench,
}: {
  group: TimelineDayGroup;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
}) {
  return (
    <li className="mb-4 last:mb-0" data-timeline-day={group.dateKey}>
      <DayHeader label={group.label} turnCount={group.turnCount} />
      <ol className="mt-2 flex flex-col gap-3">
        {group.items.map((item) =>
          item.kind === "turn" ? (
            <TurnGroup
              key={item.id}
              turn={item}
              onSendCommand={onSendCommand}
              onInsertCommand={onInsertCommand}
              onOpenPreview={onOpenPreview}
              onOpenWorkbench={onOpenWorkbench}
            />
          ) : (
            <SystemRow
              key={item.id}
              event={item.event}
              onSendCommand={onSendCommand}
              onInsertCommand={onInsertCommand}
              onOpenPreview={onOpenPreview}
              onOpenWorkbench={onOpenWorkbench}
            />
          ),
        )}
      </ol>
    </li>
  );
}

function DayHeader({ label, turnCount }: { label: string; turnCount: number }) {
  const readOnly = useContext(TimelineReadOnlyContext);
  return (
    <div
      data-testid="timeline-day-header"
      className={cn(
        "sticky z-40 flex items-center gap-2 rounded-md border border-border/50 bg-background px-2.5 py-1.5 shadow-sm",
        readOnly ? "top-11" : "top-0",
      )}
    >
      <span
        className="size-1.5 rounded-full bg-afx-brand-soft shadow-[0_0_6px_var(--afx-brand-soft)]"
        aria-hidden
      />
      <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-foreground">
        {label}
      </span>
      <span className="ml-auto font-mono text-[10px] text-muted-foreground/70">
        {turnCount} {turnCount === 1 ? "turn" : "turns"}
      </span>
    </div>
  );
}

/**
 * Renders a conversational turn with one calm rail and participant markers.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS] [DES-MESSAGES-MOCKUP-ASSISTANT]
 */
const TurnGroup = memo(function TurnGroup({
  turn,
  onSendCommand,
  onInsertCommand,
  onOpenPreview,
  onOpenWorkbench,
}: {
  turn: TimelineTurnGroup;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
}) {
  const userEvent = turn.events.find(
    (event): event is Extract<TurnEvent, { kind: "user" }> => event.kind === "user",
  );
  const userRowRef = useRef<HTMLLIElement | null>(null);
  const showTurnContext = useUserRowScrolledAbove(userRowRef);
  const handleJumpToUserMessage = useCallback(() => {
    userRowRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, []);

  return (
    <TurnPromptContext.Provider value={userEvent?.message.content ?? null}>
      <li className="relative" data-timeline-turn={turn.id}>
        {userEvent && showTurnContext ? (
          <TurnContextBar event={userEvent} onJumpToMessage={handleJumpToUserMessage} />
        ) : null}
        <span
          aria-hidden
          className="pointer-events-none absolute top-5 bottom-1 left-[10px] w-px -translate-x-1/2 bg-border/60"
        />
        <ol className="flex flex-col gap-2">
          {segmentTurnEvents(turn.events).map((segment) =>
            segment.kind === "toolRun" ? (
              <ToolRunRow key={segment.id} events={segment.events} />
            ) : (
              <TurnEventRow
                key={segment.event.id}
                event={segment.event}
                rowRef={segment.event.kind === "user" ? userRowRef : undefined}
                onSendCommand={onSendCommand}
                onInsertCommand={onInsertCommand}
                onOpenPreview={onOpenPreview}
                onOpenWorkbench={onOpenWorkbench}
              />
            ),
          )}
        </ol>
      </li>
    </TurnPromptContext.Provider>
  );
});

type ToolTurnEvent = Extract<TurnEvent, { kind: "tool" }>;
type TurnSegment =
  { kind: "event"; event: TurnEvent } | { kind: "toolRun"; id: string; events: ToolTurnEvent[] };

/**
 * Splits a turn into ordinary rows and runs of consecutive tool calls. A run
 * that is a command trace or has several calls renders as one collapsible row.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-4]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-TOOLS]
 */
function segmentTurnEvents(events: readonly TurnEvent[]): TurnSegment[] {
  const segments: TurnSegment[] = [];
  let run: ToolTurnEvent[] = [];
  const flush = () => {
    if (run.length === 0) return;
    const first = run[0];
    if (shouldGroupToolRun(run.map((event) => event.tool)))
      segments.push({ kind: "toolRun", id: `run-${first.id}`, events: run });
    else for (const event of run) segments.push({ kind: "event", event });
    run = [];
  };
  for (const event of events) {
    if (event.kind === "tool") {
      run.push(event);
      continue;
    }
    flush();
    segments.push({ kind: "event", event });
  }
  flush();
  return segments;
}

/**
 * Collapsed summary of consecutive tool calls ("6 tool calls · 4 commands ·
 * 2 edits"). Expanding shows each call's input/output card.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-4]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-TOOLS]
 */
const ToolRunRow = memo(function ToolRunRow({ events }: { events: ToolTurnEvent[] }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const tools = events.map((event) => event.tool);
  const summary = summarizeToolRun(tools);
  const single = tools.length === 1 ? tools[0] : undefined;
  const singleDescriptor = single ? toolDescriptor(single) : undefined;
  const title = singleDescriptor ? singleDescriptor.action : `${summary.total} tool calls`;
  const detail = singleDescriptor ? singleDescriptor.target : summary.breakdown;
  const MarkerIcon = singleDescriptor ? singleDescriptor.icon : Layers3;
  const tone =
    summary.running > 0
      ? "text-afx-brand animate-pulse"
      : summary.failed > 0
        ? "text-destructive"
        : "text-afx-success";
  const active = summary.activeTool ? toolDescriptor(summary.activeTool) : undefined;

  return (
    <li
      className="relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 pl-7"
      data-timeline-event="tool-run"
    >
      <div className="relative z-[8] flex justify-center pt-0.5">
        <span aria-hidden data-timeline-marker="tool-run" className={cn(MARKER_PLAIN, tone)}>
          <MarkerIcon size={12} className="shrink-0" strokeWidth={2.25} />
        </span>
      </div>
      <div className="min-w-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          data-testid="tool-run-toggle"
          onClick={() => setOpen((value) => !value)}
          className="flex w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1 py-0.5 text-left font-mono text-[11px] text-muted-foreground transition-colors hover:bg-muted/30 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
        >
          <ChevronRight
            size={11}
            aria-hidden
            className={cn("shrink-0 transition-transform", open && "rotate-90")}
          />
          <span className="shrink-0 text-foreground/80">{title}</span>
          {detail ? (
            <>
              <span aria-hidden className="shrink-0 text-muted-foreground/50">
                ·
              </span>
              <span className="min-w-0 truncate">{detail}</span>
            </>
          ) : null}
          {summary.failed > 0 ? (
            <span className="ml-auto shrink-0 pl-1 text-destructive">{summary.failed} failed</span>
          ) : null}
          {summary.running > 0 ? (
            <span
              aria-label="Running"
              className="ml-auto inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-afx-brand"
            />
          ) : null}
        </button>
        {!open && active && !single ? (
          <p className="truncate pl-5 font-mono text-[10px] text-muted-foreground/80">
            {active.action}
            {active.target ? ` ${active.target}` : ""}
          </p>
        ) : null}
        {open ? (
          <ol id={panelId} className="mt-1 flex flex-col gap-1.5">
            {tools.map((tool) => (
              <li key={tool.toolCallId}>
                <ToolEvent tool={tool} />
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </li>
  );
});

function TurnContextBar({
  event,
  onJumpToMessage,
}: {
  event: Extract<TurnEvent, { kind: "user" }>;
  onJumpToMessage: () => void;
}) {
  const readOnly = useContext(TimelineReadOnlyContext);
  const fullPrompt = normalizePrompt(event.message.content);
  const prompt = summarizePrompt(event.message.content);
  if (!fullPrompt) return null;

  return (
    <div
      className={cn("sticky z-30 h-0 overflow-visible", readOnly ? "top-[5rem]" : "top-[2.3rem]")}
    >
      <button
        type="button"
        data-testid="timeline-turn-context"
        className="ml-7 -mt-1 flex w-[calc(100%-1.75rem)] min-w-0 cursor-pointer items-start gap-1.5 rounded-md border border-afx-info/45 bg-background px-2.5 py-1.5 text-left shadow-[0_8px_22px_rgba(0,0,0,0.18)] ring-1 ring-afx-info/15 backdrop-blur transition-colors hover:border-afx-info/70 hover:bg-muted/80 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40"
        title={fullPrompt}
        aria-label={`Jump to message: ${prompt}`}
        onClick={onJumpToMessage}
      >
        <span
          className="mt-[0.35rem] size-1.5 shrink-0 rounded-full bg-afx-info shadow-[0_0_6px_currentColor]"
          aria-hidden
        />
        <span className="shrink-0 whitespace-nowrap font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-afx-info">
          You
        </span>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground/60">·</span>
        <span
          data-testid="timeline-turn-context-time"
          className="shrink-0 whitespace-nowrap font-mono text-[10px] text-muted-foreground/80"
        >
          {formatTimeMeta(event.message.createdAt)}
        </span>
        <span className="shrink-0 font-mono text-[10px] text-muted-foreground/60">·</span>
        <span
          data-testid="timeline-turn-context-prompt"
          className="line-clamp-3 min-w-0 text-[11px] leading-snug text-foreground"
        >
          {prompt}
        </span>
      </button>
    </div>
  );
}

function useUserRowScrolledAbove(ref: RefObject<HTMLElement | null>): boolean {
  const [isScrolledAbove, setIsScrolledAbove] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof IntersectionObserver === "undefined") return;

    const scrollRoot = findScrollRoot(node);
    let frame: number | null = null;
    const requestFrame = (callback: FrameRequestCallback): number =>
      window.requestAnimationFrame
        ? window.requestAnimationFrame(callback)
        : window.setTimeout(() => callback(Date.now()), 16);
    const cancelFrame = (handle: number): void => {
      if (window.cancelAnimationFrame) {
        window.cancelAnimationFrame(handle);
        return;
      }
      window.clearTimeout(handle);
    };
    const computeScrolledAbove = (
      rowRect = node.getBoundingClientRect(),
      rootRect = scrollRoot?.getBoundingClientRect() ?? null,
    ) => {
      const rootTop = rootRect?.top ?? 0;
      const next = scrollRoot && scrollRoot.scrollTop <= 0 ? false : rowRect.bottom < rootTop;
      setIsScrolledAbove((current) => (current === next ? current : next));
    };
    const scheduleCompute = () => {
      if (frame !== null) cancelFrame(frame);
      frame = requestFrame(() => {
        frame = null;
        computeScrolledAbove();
      });
    };

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry) return;
        if (entry.isIntersecting) {
          setIsScrolledAbove(false);
          return;
        }
        computeScrolledAbove(entry.boundingClientRect, entry.rootBounds);
      },
      { root: scrollRoot },
    );

    observer.observe(node);
    computeScrolledAbove();
    const scrollTarget: HTMLElement | Window = scrollRoot ?? window;
    scrollTarget.addEventListener("scroll", scheduleCompute, { passive: true });
    window.addEventListener("resize", scheduleCompute, { passive: true });

    return () => {
      observer.disconnect();
      scrollTarget.removeEventListener("scroll", scheduleCompute);
      window.removeEventListener("resize", scheduleCompute);
      if (frame !== null) cancelFrame(frame);
    };
  }, [ref]);

  return isScrolledAbove;
}

function findScrollRoot(node: HTMLElement): HTMLElement | null {
  let current = node.parentElement;
  while (current) {
    const overflowY = window.getComputedStyle(current).overflowY;
    if (overflowY === "auto" || overflowY === "scroll") return current;
    current = current.parentElement;
  }
  return null;
}

const TurnEventRow = memo(function TurnEventRow({
  event,
  rowRef,
  onSendCommand,
  onInsertCommand,
  onOpenPreview,
  onOpenWorkbench,
}: {
  event: TurnEvent;
  rowRef?: Ref<HTMLLIElement>;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
}) {
  if (event.kind === "user") {
    return (
      <li
        ref={rowRef}
        className="relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5"
        data-timeline-event={event.kind}
      >
        <div className="relative z-[8] flex justify-center pt-0.5">
          <Marker event={event} />
        </div>
        <UserBlock event={event} />
      </li>
    );
  }

  if (event.kind === "assistant") {
    return (
      <li
        className="relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5"
        data-timeline-event={event.kind}
      >
        <div className="relative z-[8] flex justify-center pt-0.5">
          <Marker event={event} />
        </div>
        <AfxBlock
          event={event}
          onSendCommand={onSendCommand}
          onInsertCommand={onInsertCommand}
          onOpenPreview={onOpenPreview}
          onOpenWorkbench={onOpenWorkbench}
        />
      </li>
    );
  }

  return (
    <li
      className="relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 pl-7"
      data-timeline-event={event.kind}
    >
      <div className="relative z-[8] flex justify-center pt-0.5">
        <Marker event={event} />
      </div>
      <div className="min-w-0">
        {event.kind === "tool" ? (
          <ToolEvent tool={event.tool} />
        ) : (
          <>
            <EventHeader event={event} />
            <EventBody
              event={event}
              onSendCommand={onSendCommand}
              onInsertCommand={onInsertCommand}
              onOpenPreview={onOpenPreview}
              onOpenWorkbench={onOpenWorkbench}
            />
          </>
        )}
      </div>
    </li>
  );
});

function UserBlock({ event }: { event: Extract<TurnEvent, { kind: "user" }> }) {
  return (
    <div className="group/message relative min-w-0">
      <EventHeader event={event} />
      <EventBody event={event} onSendCommand={() => undefined} onInsertCommand={() => undefined} />
      <CopyMessageButton content={event.message.content} />
    </div>
  );
}

function AfxBlock({
  event,
  onSendCommand,
  onInsertCommand,
  onOpenPreview,
  onOpenWorkbench,
}: {
  event: Extract<TurnEvent, { kind: "assistant" }>;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
}) {
  return (
    <div className="group/message relative min-w-0">
      <EventHeader event={event} />
      <EventBody
        event={event}
        onSendCommand={onSendCommand}
        onInsertCommand={onInsertCommand}
        onOpenPreview={onOpenPreview}
        onOpenWorkbench={onOpenWorkbench}
      />
      {event.message.streaming || !event.message.content ? null : (
        <CopyMessageButton content={event.message.content} />
      )}
    </div>
  );
}

/**
 * Hover-visible copy affordance for user and assistant rows. Copies the
 * message's raw markdown source, mirroring the code-fence copy pattern.
 */
function CopyMessageButton({ content }: { content: string }) {
  const [copied, setCopied] = useState(false);

  async function onCopy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1000);
    } catch {
      // Ignore clipboard failures in restricted webview environments.
    }
  }

  return (
    <button
      type="button"
      aria-label="Copy message"
      title="Copy message"
      onClick={() => void onCopy()}
      className={cn(
        "absolute right-0 top-0 z-[9] inline-flex h-5 w-5 items-center justify-center rounded-sm text-muted-foreground/60 opacity-0 transition-opacity hover:bg-muted hover:text-foreground focus-visible:opacity-100 group-hover/message:opacity-100",
        copied && "opacity-100 text-afx-success",
      )}
    >
      {copied ? <Check size={11} /> : <Copy size={11} />}
    </button>
  );
}

function SystemRow({
  event,
  onSendCommand,
  onInsertCommand,
  onOpenPreview,
  onOpenWorkbench,
}: {
  event: SystemEvent;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
}) {
  return (
    <li
      className="relative grid grid-cols-[20px_minmax(0,1fr)] gap-x-2.5 pl-7"
      data-timeline-event={event.kind}
    >
      <div className="relative z-[8] flex justify-center pt-0.5">
        <Marker event={event} />
      </div>
      <div className="min-w-0">
        <EventHeader event={event} />
        <EventBody
          event={event}
          onSendCommand={onSendCommand}
          onInsertCommand={onInsertCommand}
          onOpenPreview={onOpenPreview}
          onOpenWorkbench={onOpenWorkbench}
        />
      </div>
    </li>
  );
}

// Avatar circles for the conversation participants (user, AFX). Tool, error,
// and system events render as plain icons against the rail to reduce visual noise.
const MARKER_AVATAR =
  "relative flex h-5 w-5 items-center justify-center rounded-full border border-border/60 bg-background shadow-sm ring-[4px] ring-background";
const MARKER_PLAIN =
  "relative flex h-5 w-5 items-center justify-center rounded-full bg-background ring-[4px] ring-background";

/**
 * Renders the rail marker for each timeline event type.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1] [FR-6]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS] [DES-MESSAGES-MOCKUP-SYSTEM]
 */
function Marker({ event }: { event: TimelineEvent }) {
  if (event.kind === "user") {
    return (
      <span aria-hidden data-timeline-marker="user" className={cn(MARKER_AVATAR, "text-afx-info")}>
        <UserRound size={11} className="shrink-0" strokeWidth={2.5} />
      </span>
    );
  }

  if (event.kind === "assistant") {
    return (
      <span
        aria-hidden
        data-timeline-marker="assistant"
        className={cn(MARKER_AVATAR, "text-afx-brand-soft")}
      >
        <AfxLogoIcon size={14} />
      </span>
    );
  }

  if (event.kind === "tool") {
    const { icon: Icon } = toolDescriptor(event.tool);
    const { status } = event.tool;
    const tone =
      status === "running"
        ? "text-afx-brand animate-pulse"
        : status === "ok"
          ? "text-afx-success"
          : "text-destructive";
    return (
      <span aria-hidden data-timeline-marker="tool" className={cn(MARKER_PLAIN, tone)}>
        <Icon size={12} className="shrink-0" strokeWidth={2.25} />
      </span>
    );
  }

  if (event.kind === "error") {
    return (
      <span
        aria-hidden
        data-timeline-marker="error"
        className={cn(MARKER_PLAIN, "text-destructive")}
      >
        <AlertTriangle size={12} className="shrink-0" strokeWidth={2.25} />
      </span>
    );
  }

  if (event.kind === "info") {
    return (
      <span
        aria-hidden
        data-timeline-marker="info"
        className={cn(MARKER_PLAIN, "text-muted-foreground/35")}
      >
        <Info size={10} className="shrink-0" strokeWidth={2.25} />
      </span>
    );
  }

  if (event.kind === "compaction") {
    return (
      <span
        aria-hidden
        data-timeline-marker="compaction"
        className={cn(MARKER_PLAIN, "text-afx-brand-soft")}
      >
        <Scissors size={12} className="shrink-0" strokeWidth={2.25} />
      </span>
    );
  }

  if (event.kind === "note") {
    return (
      <span
        aria-hidden
        data-timeline-marker="note"
        className={cn(MARKER_PLAIN, "text-muted-foreground/60")}
      >
        <PenLine size={12} className="shrink-0" strokeWidth={2.25} />
      </span>
    );
  }

  if (event.kind === "shell") {
    return (
      <span
        aria-hidden
        data-timeline-marker="shell"
        className={cn(MARKER_PLAIN, "text-amber-500/70")}
      >
        <Terminal size={12} className="shrink-0" strokeWidth={2.25} />
      </span>
    );
  }

  return null;
}

/**
 * EventHeader — renders the eyebrow label (e.g., "You", "AFX") for message events.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1] [FR-6]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS] [DES-MESSAGES-MOCKUP-ASSISTANT]
 */
function EventHeader({ event }: { event: TimelineEvent }) {
  if (event.kind === "user") {
    return <Eyebrow tone="info" label="You" timestamp={event.message.createdAt} />;
  }
  if (event.kind === "assistant") {
    return (
      <Eyebrow tone="brand" label="AFX" timestamp={event.message.createdAt}>
        {event.message.streaming && (
          <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-afx-brand" />
        )}
      </Eyebrow>
    );
  }
  if (event.kind === "error") {
    return <Eyebrow tone="destructive" label="Error" />;
  }
  if (event.kind === "info") {
    return null;
  }
  if (event.kind === "compaction") {
    return <Eyebrow tone="brand" label="Session compacted" timestamp={event.createdAt} />;
  }
  if (event.kind === "note") {
    return (
      <div className="flex items-center gap-1.5 text-[11px]">
        <span className="font-mono font-medium uppercase tracking-[0.14em] text-muted-foreground/60">
          Note
        </span>
        <span className="font-mono text-[10px] text-muted-foreground/60">
          {formatTimeMeta(event.savedAt)}
        </span>
      </div>
    );
  }
  if (event.kind === "shell") {
    return <Eyebrow tone="brand" label="Shell" />;
  }
  // tool events render via ToolEvent (table-style). EventHeader is unused for them.
  return null;
}

/** Compresses tool action verbs into tight terminal-style labels. */
function toolEyebrow(action: string): string {
  const lower = action.toLowerCase();
  if (lower.startsWith("running command") || lower.startsWith("ran command")) return "cmd";
  if (lower.startsWith("editing") || lower.startsWith("edited")) return "edit";
  if (lower.startsWith("reading") || lower.startsWith("read")) return "read";
  if (lower.startsWith("searching") || lower.startsWith("searched")) return "search";
  if (lower.startsWith("listing") || lower.startsWith("listed")) return "list";
  if (lower.startsWith("asking") || lower.startsWith("got input")) return "input";
  return action;
}

/**
 * Eyebrow — renders a colored label with optional timestamp and trailing content.
 * Used for "You", "AFX", "Error" labels in the timeline.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS]
 */
function Eyebrow({
  tone,
  label,
  timestamp,
  children,
}: {
  tone: "info" | "brand" | "destructive";
  label: string;
  timestamp?: number;
  children?: ReactNode;
}) {
  const toneClass =
    tone === "info"
      ? "text-afx-info"
      : tone === "brand"
        ? "text-afx-brand-soft"
        : "text-destructive";
  return (
    <div className="flex items-center gap-1.5 text-[11px]">
      <span className={cn("font-mono font-medium uppercase tracking-[0.14em]", toneClass)}>
        {label}
      </span>
      {children}
      {timestamp != null && (
        <>
          <span aria-hidden className="font-mono text-[10px] text-muted-foreground/40">
            ·
          </span>
          <span className="font-mono text-[10px] text-muted-foreground/60">
            {formatTimeMeta(timestamp)}
          </span>
        </>
      )}
    </div>
  );
}

/**
 * EventBody — renders the content for each timeline event type.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1] [FR-2] [FR-3] [FR-6]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-COMPONENTS] [DES-MESSAGES-MARKDOWN] [DES-MESSAGES-MOCKUP-SYSTEM]
 */
function EventBody({
  event,
  onSendCommand,
  onInsertCommand,
  onOpenPreview,
  onOpenWorkbench,
}: {
  event: TimelineEvent;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
}) {
  const isLatestSddGuideTurn = event.id === useContext(LatestSddGuideContext);
  const readOnly = useContext(TimelineReadOnlyContext);
  if (event.kind === "user") {
    return (
      <div className="mt-1 rounded-md bg-muted/40 px-2.5 py-1.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed">
        {event.message.content}
      </div>
    );
  }
  if (event.kind === "assistant") {
    if (event.message.content) {
      const sanitizedContent = stripLegacyUiActionBlocks(event.message.content);
      const resultActions =
        readOnly || event.message.streaming ? [] : parseResultActions(sanitizedContent);
      // Only the latest SDD-editing turn owns the guide card (see D2 / P0-3).
      const sddGuide =
        !readOnly && isLatestSddGuideTurn
          ? deriveSddWorkflowGuide(event.message, resultActions)
          : null;
      const visibleContent =
        resultActions.length > 0 ? stripResultActionSections(sanitizedContent) : sanitizedContent;
      return (
        <div className="mt-0.5">
          <MarkdownMessage content={visibleContent} />
          <SddWorkflowGuideCard
            guide={sddGuide}
            onOpenPreview={onOpenPreview}
            onOpenWorkbench={onOpenWorkbench}
            onSendCommand={onSendCommand}
            onInsertCommand={onInsertCommand}
          />
          {sddGuide ? null : (
            <ResultActions
              actions={resultActions}
              onSend={(command) => onSendCommand(command)}
              onInsert={(command) => onInsertCommand(command)}
            />
          )}
          <AssistantMeta message={event.message} />
        </div>
      );
    }
    if (event.message.streaming) {
      return <div className="mt-0.5 text-[13px] text-muted-foreground">…</div>;
    }
    return null;
  }
  if (event.kind === "error") {
    const body = event.message.content.replace(/^⚠\s*/, "");
    return <ErrorBody id={event.id} body={body} />;
  }
  if (event.kind === "info") {
    const body = event.message.content.replace(/^ℹ\s*/, "");
    return (
      <div className="mt-0.5 py-0.5">
        <p className="whitespace-pre-wrap break-words font-mono text-[10px] italic leading-relaxed tracking-[0.02em] text-muted-foreground/55">
          {body}
        </p>
      </div>
    );
  }
  if (event.kind === "compaction") {
    return (
      <CompactionCard
        summary={event.summary}
        tokensBefore={event.tokensBefore}
        estimatedTokensAfter={event.estimatedTokensAfter}
      />
    );
  }
  if (event.kind === "note") {
    return (
      <div className="mt-0.5 py-0.5">
        <p className="whitespace-pre-wrap break-words font-serif text-[12px] italic leading-relaxed text-muted-foreground/60">
          {event.content}
        </p>
      </div>
    );
  }
  if (event.kind === "shell") {
    return (
      <div className="mt-1">
        <OutputCard
          command={event.command}
          stdout={event.stdout}
          stderr={event.stderr}
          exitCode={event.exitCode}
          error={event.error}
        />
      </div>
    );
  }
  // tool events are rendered by ToolEvent (table layout) — EventBody is unused.
  return null;
}

/**
 * Error row with recovery actions. Retry resends the turn's prompt and is only
 * offered on the most recent error; provider-shaped errors link to Settings.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-1] [FR-6]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-MOCKUP-SYSTEM]
 */
function ErrorBody({ id, body }: { id: string; body: string }) {
  const recovery = useContext(ErrorRecoveryContext);
  const prompt = useContext(TurnPromptContext);
  const canRetry = recovery.latestErrorId === id && Boolean(recovery.onRetry) && Boolean(prompt);
  const showSettings = Boolean(recovery.onOpenSettings) && isProviderError(body);
  return (
    <div className="mt-1 rounded-sm border border-destructive/30 bg-destructive/[0.06] px-2.5 py-1.5">
      <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-destructive">
        {linkify(body)}
      </p>
      {canRetry || showSettings ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {canRetry ? (
            <button
              type="button"
              onClick={() => recovery.onRetry?.(prompt!)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-destructive/40 px-2 py-0.5 text-[11px] text-foreground transition-colors hover:bg-destructive/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <RotateCcw size={11} aria-hidden />
              Retry
            </button>
          ) : null}
          {showSettings ? (
            <button
              type="button"
              onClick={() => recovery.onOpenSettings?.("connect")}
              className="inline-flex cursor-pointer items-center gap-1 rounded-sm border border-border px-2 py-0.5 text-[11px] text-foreground transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <Settings size={11} aria-hidden />
              Provider settings
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SddWorkflowGuideCard({
  guide,
  onOpenPreview,
  onOpenWorkbench,
  onSendCommand,
  onInsertCommand,
}: {
  guide: SddWorkflowGuide | null;
  onOpenPreview?: (path: string) => void;
  onOpenWorkbench?: () => void;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
}) {
  const [dismissedGuideIds, setDismissedGuideIds] =
    useState<ReadonlySet<string>>(readDismissedSddGuideIds);
  if (!guide || dismissedGuideIds.has(guide.id)) return null;
  const visibleFiles = guide.files.slice(0, 3);
  const overflowFiles = guide.files.length - visibleFiles.length;
  const overflowActions = guide.alternatives.slice(0, 6);

  return (
    <section
      data-testid="sdd-workflow-guide-card"
      data-guide-id={guide.id}
      aria-label="SDD workflow guide"
      className="my-1 ml-7 rounded-md border border-border/45 border-l-2 border-l-afx-brand/35 bg-background/20 px-2 py-1.5"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="shrink-0 font-mono text-[10px] uppercase tracking-[0.14em] text-afx-brand-soft">
          SDD guide
        </span>
        <span className="min-w-0 truncate text-[11px] text-muted-foreground">
          {guide.eventLabel}: {guide.feature}
        </span>
        <span className="hidden shrink-0 rounded-sm border border-border/60 px-1 font-mono text-[9px] uppercase text-muted-foreground sm:inline-flex">
          {guide.currentStep}
        </span>
        <button
          type="button"
          className="ml-auto inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground/60 hover:bg-muted hover:text-foreground"
          aria-label="Dismiss SDD guide"
          title="Dismiss this SDD guide"
          onClick={() => {
            const next = new Set(dismissedGuideIds);
            next.add(guide.id);
            const bounded = new Set([...next].slice(-50));
            writeDismissedSddGuideIds(bounded);
            setDismissedGuideIds(bounded);
          }}
        >
          <X size={12} aria-hidden />
        </button>
      </div>
      <div className="mt-1 flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
        {visibleFiles.map((file, index) => (
          <span
            key={file.path}
            className={cn(
              "min-w-0 max-w-[10rem] items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px]",
              index === 0 ? "inline-flex" : "hidden sm:inline-flex",
              file.primary
                ? "border-afx-brand/35 bg-background text-foreground"
                : "border-border/60 bg-background/60 text-muted-foreground",
            )}
            title={file.path}
          >
            <span className="shrink-0 font-mono uppercase">{file.label}</span>
            <span className="min-w-0 truncate">{basename(file.path)}</span>
          </span>
        ))}
        {guide.files.length > 1 ? (
          <span className="shrink-0 rounded-sm border border-border/50 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground sm:hidden">
            +{guide.files.length - 1} docs
          </span>
        ) : null}
        {overflowFiles > 0 ? (
          <span className="hidden rounded-sm border border-border/60 bg-background/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-flex">
            +{overflowFiles} files
          </span>
        ) : null}
      </div>
      <div className="mt-1.5 flex min-w-0 flex-nowrap items-center gap-1">
        {guide.recommended ? (
          <SddGuideCommandButton
            action={guide.recommended}
            onSendCommand={onSendCommand}
            onInsertCommand={onInsertCommand}
            primary
          />
        ) : null}
        {onOpenPreview ? (
          <button
            type="button"
            className="inline-flex size-6 shrink-0 items-center justify-center gap-1 rounded-md border border-border/60 bg-background/60 font-mono text-[10px] text-foreground/80 hover:bg-muted sm:h-6 sm:w-auto sm:px-1.5"
            aria-label={`Preview ${basename(guide.previewPath)} in AFX`}
            title={`Preview ${guide.previewPath} in AFX`}
            onClick={() => onOpenPreview(guide.previewPath)}
          >
            <BookOpenCheck size={11} aria-hidden />
            <span className="hidden sm:inline">Preview</span>
          </button>
        ) : null}
        {onOpenWorkbench ? (
          <button
            type="button"
            className="inline-flex size-6 shrink-0 items-center justify-center gap-1 rounded-md border border-border/60 bg-background/60 font-mono text-[10px] text-foreground/80 hover:bg-muted sm:h-6 sm:w-auto sm:px-1.5"
            aria-label="Open SDD Studio"
            title="Open SDD Studio"
            onClick={onOpenWorkbench}
          >
            <Layers3 size={11} aria-hidden />
            <span className="hidden sm:inline">Studio</span>
          </button>
        ) : null}
        {overflowActions.length > 0 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="inline-flex size-6 shrink-0 items-center justify-center gap-1 rounded-md border border-border/60 bg-background/60 font-mono text-[10px] text-foreground/80 hover:bg-muted sm:h-6 sm:w-auto sm:px-1.5"
                aria-label="More SDD actions"
                title="More SDD actions"
              >
                <MoreHorizontal size={11} aria-hidden />
                <span className="hidden sm:inline">More</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-1.5rem)]">
              <DropdownMenuLabel className="font-mono uppercase tracking-[0.14em]">
                More SDD actions
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              {overflowActions.map((action) => (
                <DropdownMenuItem
                  key={action.command}
                  className="flex cursor-pointer flex-col items-start gap-0.5 py-1.5"
                  onClick={() => runSddGuideAction(action, onSendCommand, onInsertCommand)}
                >
                  <span className="flex w-full items-center gap-1.5">
                    <span className="text-xs font-medium">{action.label}</span>
                    <span
                      className={cn(
                        "ml-auto shrink-0 rounded-sm px-1 text-[9px] uppercase tracking-wide",
                        action.mode === "send"
                          ? "bg-afx-brand/15 text-afx-brand-soft"
                          : "bg-muted text-muted-foreground",
                      )}
                    >
                      {action.mode === "send" ? "Run" : "Draft"}
                    </span>
                  </span>
                  <span className="w-full truncate font-mono text-[10px] text-muted-foreground">
                    {action.command}
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </section>
  );
}

const DISMISSED_SDD_GUIDES_KEY = "afx.chat.dismissedSddGuides.v1";

function readDismissedSddGuideIds(): ReadonlySet<string> {
  try {
    const raw = globalThis.localStorage?.getItem(DISMISSED_SDD_GUIDES_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === "string"));
  } catch {
    return new Set();
  }
}

function writeDismissedSddGuideIds(ids: ReadonlySet<string>): void {
  try {
    globalThis.localStorage?.setItem(DISMISSED_SDD_GUIDES_KEY, JSON.stringify([...ids]));
  } catch {
    // Restricted webviews may deny storage; in-memory dismissal still works.
  }
}

function SddGuideCommandButton({
  action,
  onSendCommand,
  onInsertCommand,
  primary,
}: {
  action: SddGuideAction;
  onSendCommand: (command: string) => void;
  onInsertCommand: (command: string) => void;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-6 min-w-0 max-w-full items-center gap-1 rounded-md border px-1.5 font-mono text-[10px] hover:bg-muted",
        primary
          ? "border-afx-brand/35 bg-afx-brand/[0.07] text-foreground"
          : "border-border/60 bg-background/60 text-foreground/85",
      )}
      title={action.command}
      onClick={() => runSddGuideAction(action, onSendCommand, onInsertCommand)}
    >
      <PenLine size={11} aria-hidden />
      <span className="truncate">{action.label}</span>
      <span
        className={cn(
          "ml-0.5 shrink-0 rounded-sm px-1 text-[9px] uppercase tracking-wide",
          action.mode === "send"
            ? "bg-afx-brand/15 text-afx-brand-soft"
            : "bg-muted text-muted-foreground",
        )}
      >
        {action.mode === "send" ? "Run" : "Draft"}
      </span>
    </button>
  );
}

function runSddGuideAction(
  action: SddGuideAction,
  onSendCommand: (command: string) => void,
  onInsertCommand: (command: string) => void,
) {
  if (action.mode === "send") {
    onSendCommand(action.command);
    return;
  }
  onInsertCommand(action.command);
}

function basename(path: string): string {
  return path.split("/").pop() ?? path;
}

// ---------------------------------------------------------------------------
// ToolEvent — compact two-row "input/output" table for tool call display.
// ---------------------------------------------------------------------------

/**
 * Renders a tool call as a compact two-row table:
 *   ┌──────────────────────────────────────────┐
 *   │ CMD │ pwd && echo "---" && ls -la         │
 *   ├─────┼────────────────────────────────────┤
 *   │ OUT │ /path/to/workspace                   │
 *   └─────┴────────────────────────────────────┘
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-4]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-TOOLS] [DES-MESSAGES-MOCKUP-TOOL]
 */
function ToolEvent({ tool }: { tool: ChatToolView }) {
  const descriptor = toolDescriptor(tool);
  const inputLabel = toolEyebrow(descriptor.action);
  const inputContent = descriptor.target;
  const isError = tool.status === "error";
  const isRunning = tool.status === "running";
  const outputLabel = isError ? "err" : "out";

  // Output preview for collapsed state.
  const summary = tool.summary ?? "";
  const firstLine = summary.split(/\r?\n/).find((line) => line.trim().length > 0) ?? "";
  const preview = firstLine.length > 140 ? `${firstLine.slice(0, 140)}…` : firstLine;
  const isMultiline = summary.includes("\n") || summary.length > 140;
  const hasOutput = summary.length > 0;
  const openFile = useContext(TimelineOpenFileContext);
  const filePath = toolFilePath(tool);
  const lineStats = editLineStats(tool);

  return (
    <div className="afx-surface-card overflow-hidden rounded-md border">
      <ToolEventRow
        label={inputLabel}
        labelTone="text-muted-foreground"
        contentTone="text-foreground/90"
      >
        {inputContent && filePath && openFile ? (
          <button
            type="button"
            title={`Open ${filePath}`}
            onClick={() => openFile(filePath, tool.firstChangedLine)}
            className="min-w-0 cursor-pointer truncate text-left underline-offset-2 hover:text-foreground hover:underline focus-visible:underline focus-visible:outline-none"
          >
            {inputContent}
          </button>
        ) : inputContent ? (
          <span className="truncate">{inputContent}</span>
        ) : (
          <span className="text-muted-foreground italic">(no arguments)</span>
        )}
        {lineStats && (lineStats.added > 0 || lineStats.removed > 0) ? (
          <span
            className="ml-auto shrink-0 pl-1.5 text-[10px]"
            aria-label={`${lineStats.added} lines added, ${lineStats.removed} lines removed`}
          >
            <span className="text-afx-success">+{lineStats.added}</span>{" "}
            <span className="text-destructive">−{lineStats.removed}</span>
          </span>
        ) : null}
        {isRunning ? (
          <span className="ml-1.5 inline-block h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-afx-brand" />
        ) : null}
      </ToolEventRow>

      {hasOutput ? (
        isMultiline ? (
          <details className="group border-t">
            <summary
              className={cn(
                "flex cursor-pointer list-none items-stretch marker:hidden hover:bg-muted/30",
                isError && "text-destructive",
              )}
            >
              <span
                className={cn(
                  "flex w-12 shrink-0 items-center justify-center border-r bg-muted/40 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em]",
                  isError ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {outputLabel}
              </span>
              <span className="flex min-w-0 flex-1 items-center gap-1.5 px-2.5 py-1.5 font-mono text-[11px]">
                <ChevronDown
                  size={11}
                  className="shrink-0 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0"
                />
                <span className="min-w-0 truncate">{preview}</span>
              </span>
            </summary>
            <pre className="max-h-64 overflow-auto border-t bg-muted/20 px-2.5 py-2 font-mono text-[11px] leading-relaxed whitespace-pre-wrap break-words text-muted-foreground">
              {summary}
            </pre>
          </details>
        ) : (
          <ToolEventRow
            label={outputLabel}
            labelTone={isError ? "text-destructive" : "text-muted-foreground"}
            contentTone={isError ? "text-destructive" : "text-foreground/80"}
            divider
          >
            <span className="truncate">{preview}</span>
          </ToolEventRow>
        )
      ) : null}
    </div>
  );
}

/**
 * A single row in the ToolEvent table with a label gutter and content cell.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-4]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-TOOLS]
 */
function ToolEventRow({
  label,
  labelTone,
  contentTone,
  divider,
  children,
}: {
  label: string;
  labelTone: string;
  contentTone: string;
  divider?: boolean;
  children: ReactNode;
}) {
  return (
    <div className={cn("flex items-stretch", divider && "border-t")}>
      <span
        className={cn(
          "flex w-12 shrink-0 items-center justify-center border-r bg-muted/40 py-1.5 font-mono text-[10px] uppercase tracking-[0.12em]",
          labelTone,
        )}
      >
        {label}
      </span>
      <span
        className={cn(
          "flex min-w-0 flex-1 items-center gap-1.5 px-2.5 py-1.5 font-mono text-[11px]",
          contentTone,
        )}
      >
        {children}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// AssistantMeta — token/cost/context metadata below assistant messages.
// ---------------------------------------------------------------------------

/** Maps technical stop reasons from the model to user-friendly labels. */
const FRIENDLY_STOP_REASONS: Record<string, string | undefined> = {
  // Natural stop — end of assistant turn (don't show, it's normal).
  end_turn: undefined,
  // Max tokens reached.
  max_tokens: "max tokens",
  // Model hit a stop sequence.
  stop_sequence: "stop sequence",
  // Model was interrupted.
  interrupt: "interrupted",
  // Session ended.
  session_end: "session ended",
  // Model requested a tool (normal for tool-using models, don't show).
  tool_use: undefined,
};

/**
 * Renders token/cost/context metadata below an assistant message.
 * Only shows data that is available and meaningful.
 *
 * @see docs/specs/212-app-chat-messages/spec.md [FR-5]
 * @see docs/specs/212-app-chat-messages/design.md [DES-MESSAGES-META]
 */
function AssistantMeta({ message }: { message: ChatMessageView }) {
  const usage = message.usage;
  const parts: string[] = [];
  if (usage) {
    parts.push(`Used ${fmtTokens(usage.tokens.total)} actual`);
    if (usage.contextUsage?.percent != null)
      parts.push(`Context ${Math.round(usage.contextUsage.percent)}%`);
    if (usage.cost > 0) parts.push(`Cost $${usage.cost.toFixed(usage.cost < 1 ? 4 : 2)}`);
  }
  // Only show stop reasons that are meaningful to the user.
  if (message.stopReason) {
    const friendlyLabel = FRIENDLY_STOP_REASONS[message.stopReason];
    if (friendlyLabel) parts.push(friendlyLabel);
  }
  if (parts.length === 0) return null;
  return (
    <div className="mt-1.5 font-mono text-[10px] tracking-wide text-muted-foreground/70">
      {parts.join(" · ")}
    </div>
  );
}

function formatTimeMeta(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

/** Matches URLs and common domain names for auto-linking in error messages. */
// ---------------------------------------------------------------------------
// CompactionCard — summary card rendered when Pi prunes old context.
// ---------------------------------------------------------------------------

/** Lightweight inline collapsible row rendered when the agent prunes old context. */
function CompactionCard({
  summary,
  tokensBefore,
  estimatedTokensAfter,
}: {
  summary: string;
  tokensBefore: number;
  estimatedTokensAfter?: number;
}) {
  const [open, setOpen] = useState(false);
  const beforeLabel = tokensBefore > 0 ? fmtTokens(tokensBefore) : null;
  const afterLabel =
    typeof estimatedTokensAfter === "number" && estimatedTokensAfter > 0
      ? fmtTokens(estimatedTokensAfter)
      : null;
  const tokenLabel =
    beforeLabel && afterLabel
      ? `${beforeLabel} -> ${afterLabel} tokens`
      : beforeLabel
        ? `${beforeLabel} tokens`
        : null;

  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-1.5 text-left"
      >
        <Scissors size={10} className="shrink-0 text-muted-foreground/50" />
        <span className="font-mono text-[10px] text-muted-foreground/60">compacted</span>
        {tokenLabel && (
          <span className="font-mono text-[10px] text-muted-foreground/40">· {tokenLabel}</span>
        )}
        <ChevronRight
          size={10}
          className={cn(
            "ml-auto shrink-0 text-muted-foreground/30 transition-transform",
            open && "rotate-90",
          )}
        />
      </button>
      {open && (
        <p className="mt-1 pl-4 whitespace-pre-wrap break-words text-[11px] leading-relaxed text-muted-foreground/60">
          {summary}
        </p>
      )}
    </div>
  );
}

const URL_RE =
  /\b(https?:\/\/[^\s<>"']+|[a-z0-9.-]+\.(?:com|org|net|io|dev|ai|app|co)(?:\/[^\s<>"']*)?)/gi;

/**
 * Converts plain text URLs into anchor tags with hover styling.
 * Handles both http URLs and bare domains.
 */
function linkify(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  let lastIdx = 0;
  let key = 0;
  for (const match of text.matchAll(URL_RE)) {
    const idx = match.index ?? 0;
    if (idx > lastIdx) parts.push(text.slice(lastIdx, idx));
    const raw = match[0];
    const href = raw.startsWith("http") ? raw : `https://${raw}`;
    parts.push(
      <a
        key={`l-${key++}`}
        href={href}
        target="_blank"
        rel="noreferrer"
        className="underline decoration-destructive/40 underline-offset-2 hover:decoration-destructive"
      >
        {raw}
      </a>,
    );
    lastIdx = idx + raw.length;
  }
  if (lastIdx < text.length) parts.push(text.slice(lastIdx));
  return parts;
}

/** Formats a token count into a human-readable string (e.g., "1.3m", "500k"). */
function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}
