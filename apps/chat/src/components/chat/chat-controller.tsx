/**
 * Chat controller — the single owner of cross-region state, bridge subscriptions,
 * action callbacks, derived flags, region slices, and the composer panel-stack
 * configuration. ChatWindow keeps only composer-local UI state and DOM refs.
 *
 * @see docs/specs/216-app-chat-window-componentization/spec.md [FR-3] [FR-6] [FR-7] [FR-10]
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-ARCH] [DES-STATE] [DES-API] [DES-DATA]
 * @see docs/specs/211-app-chat-composer/spec.md [FR-10]
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-FILES-STRIP]
 */
import {
  type ComponentType,
  type DependencyList,
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type { BlueprintWorkflowState } from "@afx/shared";
import type {
  ActiveFileContextSnapshot,
  AgentCommand,
  AgentFileView,
  AgentModel,
  AgentRuntimePhase,
  AgentRuntimeStatus,
  AgentStatus,
  AgentToChat,
  ChatImageAttachmentView,
  ChatMessageView,
  ChatTimelineItem,
  ChatToolView,
  ComposerIntentState,
  IntentSlot,
  MessageOf,
  SettingsIntentSnapshot,
  ThinkingLevel,
  WorkspaceMode,
} from "@afx/shared";
import {
  createCheckingAgentRuntimeStatus,
  getIntentPrompt,
  isIntentParentMode,
  normalizeIntentSlot,
} from "@afx/shared";

import { bridgeGetState, bridgeOn, bridgeSend, bridgeSetState } from "../../lib/bridge";
import { deriveModifiedFiles } from "../../lib/derive-modified-files";
import { type ActiveDocCtx, EMPTY_DOC_CTX, type MemoryCatalogItem } from "../../lib/doc-actions";
import { extractMentions } from "../../lib/mentions";
import { stripLegacyUiActionBlocks } from "../../lib/result-actions";
import { analyzeDanger } from "../../lib/system-command";
import { crossedUsageThresholds, readUsageWarningConfig } from "../../lib/usage-warning";
import type { AgentRecoveryActions } from "../agent-recovery-card";
import { ChatDocActionsPanelBody, ChatDocActionsPanelTitle } from "../chat-doc-actions-panel";
import { FilesPanelBody } from "../files-panel";
import { toast } from "../toast";
import { AfxPreviewHeaderAction } from "./afx-preview-header-action";
import type {
  ChatHistoryStore,
  ChatWindowFlags,
  ComposerPanelDefinition,
  ComposerPanelStackConfig,
} from "./chat.types";
import { DEFAULT_CHAT_WINDOW_FLAGS } from "./chat.types";
import { ComposerHeaderActionButton } from "./composer-header-action-button";
import {
  type BlockedActionView,
  BlockedCommandPanelBody,
  ComposerNoticePanelBody,
  QueueClearAllAction,
  QueuePanel,
  type QueuedMessage,
} from "./composer-panels";
import { selectedModelSupportsImages } from "./composer-toolbar";
import { IntentStrip, IntentStripHeaderExtras, IntentStripTitle } from "./intent-strip";

type ActiveDocContextMessage = MessageOf<AgentToChat, "chat/activeDocContext">;

function resolveMarkdownPreviewPath(
  docContext: ActiveDocCtx,
  activeFileContext: ActiveFileContextSnapshot | null,
): string | null {
  const candidate = docContext.filePath ?? activeFileContext?.path ?? null;
  if (!candidate) return null;
  const normalized = candidate.toLowerCase();
  return normalized.endsWith(".md") || normalized.endsWith(".markdown") ? candidate : null;
}

function activeDocContextFromMessage(msg: ActiveDocContextMessage): ActiveDocCtx {
  const { type: _type, ...ctx } = msg;
  void _type;
  return ctx;
}

// ---------------------------------------------------------------------------
// Types — surface boundary
// ---------------------------------------------------------------------------

/**
 * Runtime status and host-owned chat preferences mirrored by the controller.
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-FILES-STRIP]
 */
export type ChatRuntimeSettings = {
  autoOpenModifiedFiles?: boolean;
  blueprintWorkflow?: BlueprintWorkflowState;
  blueprintContext?: { name: string; repositoryName: string; revision: number } | null;
} & Partial<
  Pick<
    AgentStatus,
    | "thinkingLevel"
    | "availableThinkingLevels"
    | "steeringMode"
    | "followUpMode"
    | "autoCompactionEnabled"
    | "autoRetryEnabled"
    | "isCompacting"
    | "sessionId"
    | "sessionName"
    | "messageCount"
    | "pendingMessageCount"
    | "rpcEnabled"
  >
>;

/** Aggregated usage stats for a turn. */
export interface ChatUsageStats {
  sessionFile?: string;
  sessionId?: string;
  userMessages?: number;
  assistantMessages?: number;
  toolCalls?: number;
  toolResults?: number;
  totalMessages?: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
  cost: number;
  contextUsage?: { tokens: number | null; contextWindow: number; percent: number | null };
}

/** Command output row rendered in the timeline. */
export interface ChatCommandOutputView {
  requestId: string;
  command: string;
  stdout: string;
  stderr: string;
  exitCode?: number;
  error?: string;
  createdAt: number;
}

/** Ephemeral note confirmation rendered in the timeline. */
export interface ChatNoteEventView {
  id: string;
  content: string;
  savedAt: number;
}

/** Persisted onboarding flags from `agent/settingsSnapshot`. */
export interface OnboardingFlags {
  specModeOfferDismissed: boolean;
  specModeTooltipSeen: boolean;
  docActionsTooltipSeen: boolean;
}

/** Cached chat surface state persisted through the webview transport. */
export interface PersistedChatViewState {
  messages: ChatTimelineItem[];
  commandOutputs: ChatCommandOutputView[];
  noteEvents: ChatNoteEventView[];
  /** @see docs/specs/212-app-chat-messages/spec.md [FR-8] */
  workspaceMode?: WorkspaceMode;
  intentSlot?: IntentSlot;
  /** Modified-files batch dismissed by the user; survives webview remounts. */
  dismissedAtAssistantMessageId?: string | null;
}

/** Webview state persisted by VS Code so remounts can hydrate instantly. */
interface PersistedWebviewState {
  draft?: string;
  chatView?: PersistedChatViewState;
}

/** Cross-region state owned by the controller. */
export interface ChatControllerState {
  // Bridge-sourced / persisted
  messages: ChatTimelineItem[];
  noteEvents: ChatNoteEventView[];
  commandOutputs: ChatCommandOutputView[];
  runtime: ChatRuntimeSettings;
  usage: ChatUsageStats | null;
  queued: QueuedMessage[];
  workspaceMode: WorkspaceMode;
  intentSlot: IntentSlot;
  intentMinimized: boolean;
  hasReceivedStateSnapshot: boolean;
  hasReceivedSettingsSnapshot: boolean;
  internalAgentStatus: AgentRuntimeStatus;
  thinking: string | null;
  models: readonly AgentModel[];
  commands: readonly AgentCommand[];
  files: readonly AgentFileView[];
  activeFileContext: ActiveFileContextSnapshot | null;
  activeDocContext: ActiveDocCtx;
  customProviderLabels: Readonly<Record<string, string>>;
  onboardingFlags: OnboardingFlags;
  blockedAction: BlockedActionView | null;
  includeActiveFileContext: boolean;
  dismissedDocActionsStrip: boolean;
  afxCommandSuggestVisible: boolean;
  afxCommandSuggestDismissed: boolean;
  dismissedAtAssistantMessageId: string | null;
}

/** Computed flags derived from `state` + `props.agentStatus` override. */
export interface ChatControllerDerived {
  /** External override beats internal — App passes a status when it has one. */
  agentStatus: AgentRuntimeStatus;
  isStreaming: boolean;
  isCompacting: boolean;
  runtimeUnavailable: boolean;
  runtimeUnconfigured: boolean;
  rpcEnabled: boolean;
  isExploreMode: boolean;
}

/**
 * Composer-local callbacks used when controller actions must touch textarea,
 * draft, popover, or scroll state that intentionally remains in ChatWindow.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-STATE]
 */
export interface ComposerLocalCallbacks {
  /** Replace the draft text. */
  clearDraft?: () => void;
  setDraft?: (value: string) => void;
  /** Close slash/mention popovers and clear the active trigger. */
  closePopovers?: () => void;
  /** Move the textarea caret/focus back to the composer. */
  focusComposer?: () => void;
  /** Reset `userScrolledUp` so the next message scrolls the pane to bottom. */
  resetScroll?: () => void;
  /** Reset the prompt-history cursor (called after submit / saveAsNote). */
  resetPromptHistoryCursor?: () => void;
}

export interface ChatSubmitInput {
  draft: string;
  followUp?: boolean;
  composer?: ComposerLocalCallbacks;
}

export interface ChatStartNewSessionInput {
  composer?: ComposerLocalCallbacks;
}

export interface ChatSaveAsNoteInput {
  draft: string;
  composer?: ComposerLocalCallbacks;
}

export interface ChatHandleMemorySelectInput {
  item: MemoryCatalogItem;
  composer?: ComposerLocalCallbacks;
}

/** Stable action callbacks the controller exposes to `ChatWindow`. */
export interface ChatControllerActions {
  // Persistence
  persistChatViewState: (next: PersistedChatViewState | null) => void;

  // Bridge dispatch
  abort: () => void;
  setMode: (mode: WorkspaceMode) => void;
  acceptHostWorkspaceMode: (mode: WorkspaceMode) => boolean;
  setIntentSlot: (slot: IntentSlot) => void;
  setIntentMinimized: (minimized: boolean) => void;
  setThinkingLevel: (level: ThinkingLevel) => void;
  selectImages: () => void;
  /** Stages image files pasted or dropped into the composer. */
  attachImageFiles: (files: readonly File[]) => void;
  removeImageAttachment: (id: string) => void;
  dispatchHostAction: (action: "tasks.signOff", uri: string) => void;

  // Composer-coupled (need composer-local cleanup callbacks)
  submit: (input: ChatSubmitInput) => void;
  saveAsNote: (input: ChatSaveAsNoteInput) => void;
  startNewSession: (input?: ChatStartNewSessionInput) => void;
  handleMemorySelect: (input: ChatHandleMemorySelectInput) => void;

  // Pure controller actions
  startCompact: (composer?: ComposerLocalCallbacks, customInstructions?: string) => void;
  /** Rename the active session; the host confirms via a runtime-settings broadcast. */
  renameSession: (name: string) => void;
  /** Export the active session transcript; the host reveals the file. */
  exportSession: () => void;
  handleOpenModifiedFile: (path: string, line?: number) => void;
  handleOpenAfxPreview: (path: string) => void;
  handleOpenWorkbench: () => void;
  dismissComposerPanel: (id: string) => void;
  dismissModifiedFiles: () => void;
  dismissQueued: (id: string) => void;
  clearAllQueued: () => void;
  restoreBlockedCommand: (composer?: ComposerLocalCallbacks) => void;
  copyBlockedCommand: () => Promise<void>;
  toggleIncludeActiveFileContext: (composer?: ComposerLocalCallbacks) => void;
  selectModel: (model: AgentModel, composer?: ComposerLocalCallbacks) => void;
  setOnboardingFlag: (key: keyof OnboardingFlags, value: boolean) => void;
  setAfxCommandSuggestVisible: (value: boolean) => void;
  setAfxCommandSuggestDismissed: (value: boolean) => void;
  restartAgent: (composer?: ComposerLocalCallbacks) => void;
  /** Slash-action like `/new` or `/abort` issued from the SlashPopup. */
  dispatchSlashAction: (action: "chat/newSession" | "chat/abort") => void;
  /** Send a prepared message immediately (used by Spec-mode strips/welcomes). */
  sendNow: (content: string, composer?: ComposerLocalCallbacks) => void;
  /** Listen for the dev-only debug-panel queue injection custom event. */
  registerDebugQueueInjection: () => void;
}

// ---------------------------------------------------------------------------
// Slice contracts — the region-shaped views consumed by visual components.
// ---------------------------------------------------------------------------

export interface TopBarSlice {
  enabled: boolean;
  checking: boolean;
  status: AgentRuntimeStatus;
  runtime: ChatRuntimeSettings;
  actions: {
    onMemorySelect: (item: MemoryCatalogItem) => void;
    onNewSession: () => void;
    onCompact: () => void;
    onRestartAgent: () => void;
  };
}

export interface ConversationSlice {
  enabled: boolean;
  messages: readonly ChatTimelineItem[];
  noteEvents: readonly ChatNoteEventView[];
  commandOutputs: readonly ChatCommandOutputView[];
  hasReceivedStateSnapshot: boolean;
  hasReceivedSettingsSnapshot: boolean;
  workspaceMode: WorkspaceMode;
  activeDocContext: ActiveDocCtx;
  runtimeUnconfigured: boolean;
  rpcEnabled: boolean;
  initialPersistedChatView: PersistedChatViewState | null;
}

export interface ComposerActivitySlice {
  enabled: boolean;
  thinking: string | null;
  isStreaming: boolean;
  /** Latest running tool in the newest assistant message. */
  activeTool: ChatToolView | null;
  isSystemCommand: (draft: string) => boolean;
}

export interface ComposerSlice {
  enabled: boolean;
  dockEnabled: boolean;
  activityBarEnabled: boolean;
  attachmentTrayEnabled: boolean;
  panelStackEnabled: boolean;
  slashCommandPopoverEnabled: boolean;
  fileMentionPopoverEnabled: boolean;
  workspaceMode: WorkspaceMode;
  models: readonly AgentModel[];
  commands: readonly AgentCommand[];
  files: readonly AgentFileView[];
  selectedModel:
    | Pick<AgentModel, "provider" | "id" | "name" | "instanceId" | "authMethod" | "input">
    | undefined;
  thinkingLevel: ThinkingLevel | undefined;
  availableThinkingLevels: readonly ThinkingLevel[] | undefined;
  attachments: readonly ChatImageAttachmentView[];
  includeActiveFileContext: boolean;
  /** True when an editor file is open and can be offered as context. */
  hasActiveFile: boolean;
  activeFileDisplayName: string;
  activeFileDisplayPath: string;
  customProviderLabels: Readonly<Record<string, string>>;
  isStreaming: boolean;
  isCompacting: boolean;
  runtimeUnavailable: boolean;
  runtimeUnconfigured: boolean;
  rpcEnabled: boolean;
}

export interface FooterSlice {
  enabled: boolean;
  usageStatsEnabled: boolean;
  usage: ChatUsageStats | null;
  /** True when an enabled usage-warning threshold is crossed for this session. */
  usageWarningActive: boolean;
  isCheckingAgent: boolean;
  runtimeUnavailable: boolean;
  runtimeUnconfigured: boolean;
  isStreaming: boolean;
  rpcEnabled: boolean;
  agentPhase: AgentRuntimePhase;
  workspaceMode: WorkspaceMode;
  intentLabel: string | null;
  onPiWarningClick?: () => void;
}

export interface HistorySlice {
  enabled: boolean;
  historyStore: ChatHistoryStore | null;
}

export interface ChatControllerRegionSlices {
  topBar: TopBarSlice;
  conversation: ConversationSlice;
  composer: ComposerSlice;
  composerActivity: ComposerActivitySlice;
  footer: FooterSlice;
  history: HistorySlice;
}

export interface ChatControllerBridge {
  getState: typeof bridgeGetState;
  setState: typeof bridgeSetState;
  send: typeof bridgeSend;
  on: typeof bridgeOn;
}

export interface ChatController {
  flags: ChatWindowFlags;
  initialPersistedChatView: PersistedChatViewState | null;
  /** Reserved controller slot for future durable chat-history persistence. */
  historyStore: ChatHistoryStore | null;
  bridge: ChatControllerBridge;
  state: ChatControllerState;
  derived: ChatControllerDerived;
  actions: ChatControllerActions;
  slices: ChatControllerRegionSlices;
  /** Panel registry config built from current state + lifted strip actions. */
  composerPanelStackConfig: ComposerPanelStackConfig;
}

export interface UseChatControllerProps {
  flags?: Partial<ChatWindowFlags>;
  externalAgentStatus?: AgentRuntimeStatus;
  recoveryActions?: AgentRecoveryActions;
  isCheckingAgent?: boolean;
  onPromptHistoryAppend?: (prompt: string) => void;
  /**
   * Composer-local callbacks owned by `ChatWindow` (textarea focus, draft
   * clearing, popover open/close, scroll reset, prompt-history cursor reset).
   * The controller wires these into panel-registry actions so chrome buttons
   * (e.g. "Switch to Code" on the blocked-command panel) can update composer-
   * local state without re-implementing it.
   */
  composerLocal?: ComposerLocalCallbacks;
}

export type ChatBridgeUnsubscribe = () => void;
export type ChatBridgeSubscriptionFactory = (
  bridge: ChatControllerBridge,
) => readonly ChatBridgeUnsubscribe[];

export function useChatBridgeSubscriptions(
  createSubscriptions: ChatBridgeSubscriptionFactory,
  deps: DependencyList,
): void {
  useEffect(() => {
    const subscriptions = createSubscriptions({
      getState: bridgeGetState,
      setState: bridgeSetState,
      send: bridgeSend,
      on: bridgeOn,
    });
    return () => subscriptions.forEach((unsubscribe) => unsubscribe());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller owns handler dependency selection.
  }, deps);
}

const STABLE_BRIDGE: ChatControllerBridge = {
  getState: bridgeGetState,
  setState: bridgeSetState,
  send: bridgeSend,
  on: bridgeOn,
};

/**
 * Returns a callback whose identity stays stable for the component's lifetime
 * but always invokes the latest `fn` (via a ref). Used by the controller and
 * by `ChatWindow` so action callbacks don't break downstream memoization when
 * their internal state dependencies change.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-PERF]
 */
export function useStableCallback<TArgs extends unknown[], TReturn>(
  fn: (...args: TArgs) => TReturn,
): (...args: TArgs) => TReturn {
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  return useCallback((...args: TArgs) => ref.current(...args), []);
}

const DEFAULT_ONBOARDING_FLAGS: OnboardingFlags = {
  specModeOfferDismissed: false,
  specModeTooltipSeen: false,
  docActionsTooltipSeen: false,
};

// ---------------------------------------------------------------------------
// useChatController — owns everything except composer-local UI state.
// ---------------------------------------------------------------------------

export function useChatController({
  flags,
  externalAgentStatus,
  recoveryActions,
  isCheckingAgent = false,
  onPromptHistoryAppend,
  composerLocal,
}: UseChatControllerProps = {}): ChatController {
  const mergedFlags = useMemo<ChatWindowFlags>(
    () => ({ ...DEFAULT_CHAT_WINDOW_FLAGS, ...flags }),
    [flags],
  );
  const [initialPersistedChatView] = useState(() => readPersistedChatViewState());
  const historyStore: ChatHistoryStore | null = null;

  // Cross-region / bridge-sourced / persisted state. Every field below either
  // (a) is read by more than one visual region, or (b) arrives from a bridge
  // subscription, or (c) survives across remounts via the persisted-view
  // hydration above. ChatWindow consumes these via `controller.state.X`.
  const [messages, setMessages] = useState<ChatTimelineItem[]>(
    () => initialPersistedChatView?.messages ?? [],
  );
  const [noteEvents, setNoteEvents] = useState<ChatNoteEventView[]>(
    () => initialPersistedChatView?.noteEvents ?? [],
  );
  const [commandOutputs, setCommandOutputs] = useState<ChatCommandOutputView[]>(
    () => initialPersistedChatView?.commandOutputs ?? [],
  );
  const [runtime, setRuntime] = useState<ChatRuntimeSettings>({});
  const [usage, setUsage] = useState<ChatUsageStats | null>(null);
  const [queued, setQueued] = useState<QueuedMessage[]>([]);
  const [imageAttachments, setImageAttachments] = useState<ChatImageAttachmentView[]>([]);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(
    () => initialPersistedChatView?.workspaceMode ?? "code",
  );
  const [intentSlot, setIntentSlotState] = useState<IntentSlot>(
    () => initialPersistedChatView?.intentSlot ?? 1,
  );
  const [intentMinimized, setIntentMinimizedState] = useState(false);
  const [hasReceivedStateSnapshot, setHasReceivedStateSnapshot] = useState(
    () => initialPersistedChatView !== null,
  );
  const [hasReceivedSettingsSnapshot, setHasReceivedSettingsSnapshot] = useState(
    () => initialPersistedChatView?.workspaceMode != null,
  );
  const [internalAgentStatus, setInternalAgentStatus] = useState<AgentRuntimeStatus>(
    () => externalAgentStatus ?? createCheckingAgentRuntimeStatus(),
  );
  const [thinking, setThinking] = useState<string | null>(null);
  const [models, setModels] = useState<readonly AgentModel[]>([]);
  const [commands, setCommands] = useState<readonly AgentCommand[]>([]);
  const [files, setFiles] = useState<readonly AgentFileView[]>([]);
  const [activeFileContext, setActiveFileContext] = useState<ActiveFileContextSnapshot | null>(
    null,
  );
  const [activeDocContext, setActiveDocContext] = useState<ActiveDocCtx>(EMPTY_DOC_CTX);
  const [customProviderLabels, setCustomProviderLabels] = useState<
    Readonly<Record<string, string>>
  >({});
  const [onboardingFlags, setOnboardingFlags] = useState<OnboardingFlags>(DEFAULT_ONBOARDING_FLAGS);
  const [blockedAction, setBlockedAction] = useState<BlockedActionView | null>(null);
  const [includeActiveFileContext, setIncludeActiveFileContext] = useState(true);
  const [dismissedDocActionsStrip, setDismissedDocActionsStrip] = useState(false);
  const [afxCommandSuggestVisible, setAfxCommandSuggestVisibleState] = useState(false);
  const [afxCommandSuggestDismissed, setAfxCommandSuggestDismissedState] = useState(false);
  const [dismissedAtAssistantMessageId, setDismissedAtAssistantMessageId] = useState<string | null>(
    () => initialPersistedChatView?.dismissedAtAssistantMessageId ?? null,
  );

  // Refs keep long-lived bridge handlers aligned with the latest mode,
  // command, and dangerous-command confirmation state.
  const pendingWorkspaceModeRef = useRef<WorkspaceMode | null>(null);
  const pendingIntentSlotRef = useRef<IntentSlot | null>(null);
  const pendingIntentMinimizedRef = useRef<boolean | null>(null);
  const latestWorkspaceModeRef = useRef<WorkspaceMode>(workspaceMode);
  const latestIntentSlotRef = useRef<IntentSlot>(intentSlot);
  const afxCommandSuggestDismissedRef = useRef(false);
  const pendingAfxCommandSuggestRef = useRef(false);
  const activeCommandRef = useRef<{ requestId: string; command: string } | null>(null);
  const pendingDangerousRef = useRef<{ requestId: string; command: string } | null>(null);
  const lastAutoOpenedMessageRef = useRef<string | null>(null);
  const liveEditToolCallIdsRef = useRef(new Set<string>());
  /** requestId of the in-flight chat/selectImages round-trip; null when idle. */
  const pendingImageSelectRef = useRef<string | null>(null);
  /** Mirror of `imageAttachments` for long-lived bridge handlers. */
  const imageAttachmentsRef = useRef<ChatImageAttachmentView[]>([]);
  /** One usage-warning toast per session per threshold type. */
  const usageWarningFiredRef = useRef<{ cost: boolean; context: boolean }>({
    cost: false,
    context: false,
  });

  useEffect(() => {
    latestWorkspaceModeRef.current = workspaceMode;
  }, [workspaceMode]);
  useEffect(() => {
    latestIntentSlotRef.current = intentSlot;
  }, [intentSlot]);
  useEffect(() => {
    afxCommandSuggestDismissedRef.current = afxCommandSuggestDismissed;
  }, [afxCommandSuggestDismissed]);
  useEffect(() => {
    imageAttachmentsRef.current = imageAttachments;
  }, [imageAttachments]);

  // Derived flags read by slices, the panel-stack config, and several actions.
  // `agentStatus` prefers the external status the host passes via `ChatProps`
  // and falls back to the internal one the controller maintains from `agent/*`
  // bridge messages.
  const agentStatus = externalAgentStatus ?? internalAgentStatus;
  const isStreaming = agentStatus.isStreaming;
  const isCompacting = runtime.isCompacting === true;
  const runtimeUnavailable = agentStatus.phase === "disconnected" || agentStatus.phase === "error";
  const runtimeUnconfigured = agentStatus.runtimeConfigured === false;
  const rpcEnabled = runtime.rpcEnabled === true || agentStatus.rpcEnabled === true;
  const isExploreMode = workspaceMode === "explore";
  const activeIntentLabel = isIntentParentMode(workspaceMode)
    ? getIntentPrompt(workspaceMode, intentSlot).label
    : null;
  const activeFileDisplayName = activeFileContext?.name ?? "No active file";
  const activeFileDisplayPath = activeFileContext?.path ?? "No active editor file";
  const activePreviewPath = resolveMarkdownPreviewPath(activeDocContext, activeFileContext);

  // Compaction lifecycle. `setCompactionActive` flips a single bit on the
  // runtime snapshot so the composer/footer can show the "Compacting…" state;
  // `completeCompaction` (fired by the `agent/compacted` handler) clears the
  // queue, returns the agent to `ready`, drops the thinking text, and toasts.
  const setCompactionActive = useCallback((isActive: boolean): void => {
    setRuntime((current) => ({ ...current, isCompacting: isActive }));
  }, []);

  const completeCompaction = useStableCallback((): void => {
    setQueued([]);
    setCompactionActive(false);
    setInternalAgentStatus((current) => ({
      ...current,
      phase: current.running ? "ready" : current.phase,
      isStreaming: false,
    }));
    setThinking(null);
    toast.success("Session compacted", "History compacted into a summary.");
  });

  // A pending local mode change wins over stale host snapshots until the host
  // confirms the same mode.
  const acceptHostWorkspaceMode = useStableCallback((mode: WorkspaceMode): boolean => {
    if (pendingWorkspaceModeRef.current && pendingWorkspaceModeRef.current !== mode) return false;
    if (pendingWorkspaceModeRef.current === mode) pendingWorkspaceModeRef.current = null;
    setWorkspaceMode(mode);
    return true;
  });

  const setMode = useStableCallback((mode: WorkspaceMode) => {
    pendingWorkspaceModeRef.current = mode;
    setWorkspaceMode((current) => (current === mode ? current : mode));
    if (mode !== "code") {
      setAfxCommandSuggestVisibleState(false);
      pendingAfxCommandSuggestRef.current = false;
    }
    bridgeSend({ type: "chat/setMode", requestId: createChatUid(), mode });
  });

  const acceptHostIntentState = useStableCallback((slot: IntentSlot, minimized: boolean): void => {
    if (pendingIntentSlotRef.current === slot) pendingIntentSlotRef.current = null;
    if (pendingIntentMinimizedRef.current === minimized) pendingIntentMinimizedRef.current = null;

    if (pendingIntentSlotRef.current == null) {
      latestIntentSlotRef.current = slot;
      setIntentSlotState(slot);
    }
    if (pendingIntentMinimizedRef.current == null) {
      setIntentMinimizedState(minimized);
    }
  });

  const setIntentSlot = useStableCallback((slot: IntentSlot) => {
    const normalized = normalizeIntentSlot(slot);
    pendingIntentSlotRef.current = normalized;
    latestIntentSlotRef.current = normalized;
    setIntentSlotState(normalized);
    bridgeSend({ type: "chat/setIntentSlot", requestId: createChatUid(), slot: normalized });
  });

  const setIntentMinimized = useStableCallback((minimized: boolean) => {
    pendingIntentMinimizedRef.current = minimized;
    setIntentMinimizedState(minimized);
    bridgeSend({ type: "chat/setIntentMinimized", requestId: createChatUid(), minimized });
  });

  const markAfxCommandIfCodeMode = useCallback((content: string): void => {
    if (latestWorkspaceModeRef.current !== "code") return;
    if (/^\/afx-[a-z-]+(?:\s|$)/i.test(content.trim())) {
      pendingAfxCommandSuggestRef.current = true;
    }
  }, []);

  // ChatWindow has no direct bridge subscriptions; host messages hydrate and
  // update the chat surface here.
  useChatBridgeSubscriptions(
    (bridge) => {
      const offs = [
        // Full snapshot from host
        bridge.on("chat/state", (msg) => {
          liveEditToolCallIdsRef.current.clear();
          lastAutoOpenedMessageRef.current = null;
          setHasReceivedStateSnapshot(true);
          setMessages(sanitizeTimelineMessages(msg.messages));
          if (msg.messages.length === 0) {
            setCommandOutputs([]);
            setNoteEvents([]);
            setUsage(null);
            setAfxCommandSuggestVisibleState(false);
            pendingAfxCommandSuggestRef.current = false;
          }
          setInternalAgentStatus((p) => ({
            ...p,
            phase: msg.isStreaming ? "busy" : p.phase,
            isStreaming: msg.isStreaming,
          }));
        }),

        // New message start
        bridge.on("chat/messageStart", (msg) => {
          if (msg.role === "user") liveEditToolCallIdsRef.current.clear();
          setMessages((prev: ChatTimelineItem[]) =>
            prev.some((m) => m.id === msg.id)
              ? prev
              : [
                  ...prev,
                  {
                    id: msg.id,
                    role: msg.role,
                    content:
                      msg.role === "assistant"
                        ? stripLegacyUiActionBlocks(msg.content ?? "")
                        : (msg.content ?? ""),
                    createdAt: msg.createdAt,
                    streaming: msg.role === "assistant",
                  },
                ],
          );
          if (msg.role === "assistant") setThinking(null);
        }),

        bridge.on("chat/messageDelta", (msg) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msg.id && "content" in m ? { ...m, content: m.content + msg.delta } : m,
            ),
          );
        }),

        bridge.on("chat/thinkingDelta", (msg) => {
          setThinking((prev) => (prev ?? "") + msg.delta);
        }),

        bridge.on("chat/messageEnd", (msg) => {
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== msg.id || !("content" in m)) return m;
              return sanitizeTimelineMessage({
                ...m,
                streaming: false,
                stopReason: msg.stopReason,
              });
            }),
          );
          if (
            pendingAfxCommandSuggestRef.current &&
            latestWorkspaceModeRef.current === "code" &&
            !afxCommandSuggestDismissedRef.current
          ) {
            pendingAfxCommandSuggestRef.current = false;
            setAfxCommandSuggestVisibleState(true);
          }
          setThinking(null);
        }),

        bridge.on("chat/toolStart", (msg) => {
          liveEditToolCallIdsRef.current.add(msg.toolCallId);
          const args = msg.args as Record<string, unknown> | undefined;
          setMessages((prev) => {
            const copy = [...prev];
            for (let i = copy.length - 1; i >= 0; i--) {
              if (copy[i].role === "assistant") {
                const m = copy[i] as ChatMessageView;
                copy[i] = {
                  ...m,
                  tools: [
                    ...(m.tools ?? []),
                    {
                      toolCallId: msg.toolCallId,
                      toolName: msg.toolName,
                      status: "running" as const,
                      args,
                    },
                  ],
                };
                break;
              }
            }
            return copy;
          });
        }),

        bridge.on("chat/toolDelta", (msg) => {
          setMessages((prev) =>
            prev.map((m) => {
              if (!("tools" in m)) return m;
              const typed = m;
              return {
                ...typed,
                tools: (typed.tools ?? []).map((t: ChatToolView) => {
                  if (t.toolCallId !== msg.toolCallId) return t;
                  const output = `${t.output ?? t.summary ?? ""}${msg.delta}`;
                  return { ...t, output, summary: output };
                }),
              };
            }),
          );
        }),

        bridge.on("chat/toolEnd", (msg) => {
          setMessages((prev) =>
            prev.map((m) => {
              if (!("tools" in m)) return m;
              const typed = m;
              return {
                ...typed,
                tools: (typed.tools ?? []).map((t: ChatToolView) =>
                  t.toolCallId === msg.toolCallId
                    ? {
                        ...t,
                        status: msg.ok ? "ok" : "error",
                        summary: msg.summary ?? t.summary,
                        firstChangedLine: msg.firstChangedLine ?? t.firstChangedLine,
                      }
                    : t,
                ),
              };
            }),
          );
        }),

        bridge.on("agent/status", (msg) => {
          setInternalAgentStatus(msg.status);
          if (!msg.status.isStreaming) setThinking(null);
        }),

        bridge.on("chat/usage", (msg) => {
          const usageValue: ChatUsageStats = {
            sessionFile: msg.sessionFile,
            sessionId: msg.sessionId,
            userMessages: msg.userMessages,
            assistantMessages: msg.assistantMessages,
            toolCalls: msg.toolCalls,
            toolResults: msg.toolResults,
            totalMessages: msg.totalMessages,
            tokens: msg.tokens,
            cost: msg.cost,
            contextUsage: msg.contextUsage,
          };
          setUsage(usageValue);
          // Usage-warning thresholds: fire one toast per session per type.
          const crossed = crossedUsageThresholds(readUsageWarningConfig(), {
            cost: usageValue.cost,
            contextPercent: usageValue.contextUsage?.percent ?? null,
          });
          if (crossed.cost && !usageWarningFiredRef.current.cost) {
            usageWarningFiredRef.current.cost = true;
            toast.error(
              "Usage warning",
              `Session cost reached $${usageValue.cost.toFixed(2)} — consider a new session.`,
            );
          }
          if (crossed.context && !usageWarningFiredRef.current.context) {
            usageWarningFiredRef.current.context = true;
            const percent = Math.round(usageValue.contextUsage?.percent ?? 0);
            toast.error(
              "Usage warning",
              `Context is ${percent}% full — compact the session to keep quality high.`,
            );
          }
          if (msg.messageId) {
            setMessages((prev) =>
              prev.map((m) => (m.id === msg.messageId ? { ...m, usage: usageValue } : m)),
            );
          }
        }),

        bridge.on("chat/error", (msg) => {
          if (msg.showToast !== false) {
            toast.error("Agent runtime error", msg.message);
          }
          setInternalAgentStatus((p) => ({
            ...p,
            phase: p.running ? "ready" : p.phase,
            isStreaming: false,
          }));
          setThinking(null);
          if (msg.displayInTranscript === false) return;
          setMessages((prev) => [
            ...prev,
            {
              id: createChatUid(),
              role: "assistant",
              content: `⚠ ${msg.message}`,
              createdAt: Date.now(),
            },
          ]);
        }),

        bridge.on("chat/aborted", () => {
          setInternalAgentStatus((p) => ({
            ...p,
            phase: p.running ? "ready" : p.phase,
            isStreaming: false,
          }));
          setThinking(null);
          setMessages((prev) => {
            let touched = false;
            const next = prev.map((m) => {
              if (!("tools" in m)) return m;
              const tools = m.tools ?? [];
              if (!tools.some((t) => t.status === "running")) return m;
              touched = true;
              return {
                ...m,
                tools: tools.map((t) =>
                  t.status === "running" ? { ...t, status: "error" as const } : t,
                ),
              };
            });
            return touched ? next : prev;
          });
        }),

        bridge.on("agent/models", (msg) => {
          setModels(msg.models);
        }),

        bridge.on("agent/modelChanged", (msg) => {
          setModels((prev) =>
            prev.some(
              (m) =>
                m.provider === msg.model.provider &&
                m.id === msg.model.id &&
                (m.instanceId ?? "default") === (msg.model.instanceId ?? "default") &&
                (m.authMethod ?? "external") === (msg.model.authMethod ?? "external"),
            )
              ? prev
              : [...prev, msg.model],
          );
          setInternalAgentStatus((p) => ({
            ...p,
            model: {
              provider: msg.model.provider,
              id: msg.model.id,
              name: msg.model.name,
              reasoning: msg.model.reasoning,
              input: msg.model.input,
              source: msg.model.source,
              instanceId: msg.model.instanceId,
              instanceLabel: msg.model.instanceLabel,
              authMethod: msg.model.authMethod,
            },
          }));
        }),

        bridge.on("agent/commands", (msg) => {
          setCommands(msg.commands);
        }),

        bridge.on("agent/settingsSnapshot", (msg) => {
          setIncludeActiveFileContext(msg.snapshot.context?.includeActiveFileContext ?? true);
          const hostIntent = resolveSettingsIntentState(msg.snapshot.intent);
          acceptHostIntentState(hostIntent.slot, hostIntent.minimized);
          acceptHostWorkspaceMode(msg.snapshot.mode?.active ?? "code");
          if (msg.snapshot.onboarding) {
            setOnboardingFlags(msg.snapshot.onboarding);
          }
          const piSdkProviders = msg.snapshot.customModels?.piSdk.providers ?? [];
          const labels: Record<string, string> = {};
          for (const summary of piSdkProviders) {
            if (summary.displayName) labels[summary.id] = summary.displayName;
          }
          setCustomProviderLabels(labels);
          setHasReceivedSettingsSnapshot(true);
        }),

        bridge.on("agent/actionBlocked", (msg) => {
          if (!acceptHostWorkspaceMode(msg.mode)) return;
          setBlockedAction({
            requestId: msg.requestId ?? createChatUid(),
            command: msg.command?.trim() ?? "",
            title: msg.title,
            message: msg.message,
            mode: msg.mode,
          });
        }),

        bridge.on("agent/activeFileContext", (msg) => {
          setActiveFileContext(msg.snapshot);
        }),

        bridge.on("chat/activeDocContext", (msg) => {
          setActiveDocContext((prev) => {
            const next = activeDocContextFromMessage(msg);
            if (
              prev.feature !== next.feature ||
              prev.filePath !== next.filePath ||
              prev.docKind !== next.docKind ||
              prev.format !== next.format
            ) {
              setDismissedDocActionsStrip(false);
            }
            return next;
          });
        }),

        bridge.on("agent/files", (msg) => {
          setFiles(msg.files);
        }),

        bridge.on("chat/imagesSelected", (msg) => {
          // A requestId correlates the message to a chat/selectImages round-trip;
          // stale or unexpected responses are dropped. Messages without a
          // requestId are host-initiated tray restores and always apply.
          if (msg.requestId != null) {
            if (pendingImageSelectRef.current !== msg.requestId) return;
            pendingImageSelectRef.current = null;
          }
          if (!msg.ok) {
            toast.error("Image attach failed", msg.error ?? "The host could not attach images.");
            return;
          }
          if (msg.attachments.length === 0) return;
          const { attachments: nextAttachments, dropped } = dedupeImageAttachments(
            imageAttachmentsRef.current,
            msg.attachments,
          );
          setImageAttachments(nextAttachments);
          if (dropped.length > 0) {
            bridge.send({
              type: "chat/discardImages",
              requestId: createChatUid(),
              imageAttachmentIds: dropped.map((item) => item.id),
            });
            toast.info("Attachment limit is 8 — oldest removed.");
          }
        }),

        bridge.on("chat/sessionExported", (msg) => {
          if (msg.ok) {
            toast.success("Transcript exported");
            return;
          }
          toast.error("Export failed", msg.error ?? "The transcript could not be exported.");
        }),

        bridge.on("chat/blueprintWorkflow", (msg) => {
          setRuntime((previous) => ({ ...previous, blueprintWorkflow: msg.state }));
        }),

        bridge.on("agent/runtimeSettings", (msg) => {
          setRuntime((previous) => ({
            ...msg.settings,
            blueprintWorkflow: previous.blueprintWorkflow,
          }));
          const pending = msg.settings.pendingMessageCount;
          if (typeof pending === "number") {
            const normalized = Math.max(0, pending);
            setQueued((q) => (q.length <= normalized ? q : q.slice(q.length - normalized)));
          }
        }),

        bridge.on("agent/compacted", completeCompaction),

        bridge.on("agent/signOffComplete", (msg) => {
          if (!msg.ok) {
            toast.error("Sign Off failed", msg.error ?? "The host could not apply the edit.");
            return;
          }
          if ((msg.rowsTicked ?? 0) === 0) {
            toast.info("Already signed off", "No Human cells needed updating.");
            return;
          }
          const rows = msg.rowsTicked ?? 0;
          // The host returns the final status, including files that were already Living.
          const status = msg.newStatus === "Living" ? " · Status is Living" : "";
          const title = `${rows} row${rows === 1 ? "" : "s"} signed off${status}`;
          toast.success(title, "⌘Z reverts the edit.");
        }),

        bridge.on("agent/commandOutput", (msg) => {
          setCommandOutputs((prev) => {
            const idx = prev.findIndex((o) => o.requestId === msg.requestId);
            if (idx === -1) {
              const cmd =
                activeCommandRef.current?.requestId === msg.requestId
                  ? activeCommandRef.current.command
                  : "";
              return [
                ...prev,
                {
                  requestId: msg.requestId,
                  command: cmd,
                  stdout: msg.kind !== "stderr" && !msg.done ? (msg.delta ?? "") : "",
                  stderr: msg.kind === "stderr" ? (msg.delta ?? "") : "",
                  error: msg.error,
                  exitCode: msg.done ? msg.exitCode : undefined,
                  createdAt: Date.now(),
                },
              ];
            }
            const next = [...prev];
            const existing = next[idx];
            next[idx] = {
              ...existing,
              stdout:
                !msg.done && msg.kind !== "stderr"
                  ? existing.stdout + (msg.delta ?? "")
                  : existing.stdout,
              stderr:
                !msg.done && msg.kind === "stderr"
                  ? existing.stderr + (msg.delta ?? "")
                  : existing.stderr,
              error: msg.error ?? existing.error,
              exitCode: msg.done ? msg.exitCode : existing.exitCode,
            };
            return next;
          });
        }),

        bridge.on("agent/dangerousConfirmed", (msg) => {
          if (pendingDangerousRef.current?.requestId === msg.requestId) {
            const { command } = pendingDangerousRef.current;
            pendingDangerousRef.current = null;
            if (msg.confirmed) {
              bridge.send({ type: "chat/runCommand", requestId: msg.requestId, command });
            }
          }
        }),
      ];

      // Handshake on mount
      bridge.send({ type: "chat/getState" });
      bridge.send({ type: "chat/getModels", requestId: createChatUid() });
      bridge.send({ type: "chat/getCommands", requestId: createChatUid() });
      bridge.send({ type: "chat/getSettingsSnapshot", requestId: createChatUid() });

      return offs;
    },
    [acceptHostIntentState, acceptHostWorkspaceMode, completeCompaction],
  );

  // Webview-state persistence — VS Code retains an opaque blob across webview
  // remounts; we use it to seed `messages`, `commandOutputs`, `noteEvents`,
  // and `workspaceMode` so a tab switch lands directly on the prior transcript
  // instead of flashing the empty welcome card.
  //
  // The effect below writes whenever any of those four atoms change AND we
  // have either real timeline content or a confirmed settings snapshot; this
  // avoids writing the trivial empty shape on first paint before the host has
  // had a chance to push anything.
  const persistAction = useStableCallback((next: PersistedChatViewState | null) =>
    persistChatViewState(next),
  );
  useEffect(() => {
    const hasTimelineContent =
      messages.length > 0 || commandOutputs.length > 0 || noteEvents.length > 0;
    const shouldPersistMode = hasReceivedSettingsSnapshot;
    if (!hasReceivedStateSnapshot && !hasTimelineContent && !shouldPersistMode) return;

    persistAction(
      hasTimelineContent
        ? {
            messages: sanitizeTimelineMessages(messages),
            commandOutputs: [...commandOutputs],
            noteEvents: [...noteEvents],
            workspaceMode,
            intentSlot,
            dismissedAtAssistantMessageId,
          }
        : shouldPersistMode
          ? {
              messages: [],
              commandOutputs: [],
              noteEvents: [],
              workspaceMode,
              intentSlot,
              dismissedAtAssistantMessageId,
            }
          : null,
    );
  }, [
    commandOutputs,
    dismissedAtAssistantMessageId,
    hasReceivedSettingsSnapshot,
    hasReceivedStateSnapshot,
    intentSlot,
    messages,
    noteEvents,
    persistAction,
    workspaceMode,
  ]);

  //
  // All public actions use `useStableCallback` so their identity stays stable
  // for the controller's lifetime. This is the critical perf invariant: when
  // state (e.g. `isStreaming`) changes, action references must not invalidate —
  // otherwise every downstream memoized child re-renders. The full memoization
  // table this protects is in
  // `docs/specs/216-app-chat-window-componentization/design.md [DES-PERF]`.

  // Modified-files derivation drives both the panel definition's visibility and
  // the `dismissModifiedFiles` action, so compute once here.
  const { files: modifiedFiles, latestEditingAssistantMessageId } = useMemo(
    () => deriveModifiedFiles(messages),
    [messages],
  );
  const filesPanelVisible =
    modifiedFiles.length > 0 &&
    latestEditingAssistantMessageId !== null &&
    latestEditingAssistantMessageId !== dismissedAtAssistantMessageId;

  const abort = useStableCallback(() => {
    bridgeSend({ type: "chat/abort" });
  });

  const setThinkingLevel = useStableCallback((level: ThinkingLevel) => {
    setRuntime((r) => ({ ...r, thinkingLevel: level }));
    bridgeSend({ type: "chat/setThinkingLevel", requestId: createChatUid(), level });
  });

  const dispatchHostAction = useStableCallback((action: "tasks.signOff", uri: string) => {
    bridgeSend({ type: "chat/hostAction", requestId: createChatUid(), action, uri });
  });

  const handleOpenModifiedFile = useStableCallback((p: string, line?: number) => {
    bridgeSend({ type: "chat/openFile", path: p, line });
  });

  const handleOpenAfxPreview = useStableCallback((p: string) => {
    bridgeSend({ type: "chat/openFile", path: p, mode: "afxPreview" });
  });

  const handleOpenGitChanges = useStableCallback((p: string) => {
    bridgeSend({ type: "chat/openFile", path: p, mode: "gitChanges" });
  });

  const handleOpenWorkbench = useStableCallback(() => {
    bridgeSend({ type: "chat/openWorkbench", requestId: createChatUid() });
  });

  useEffect(() => {
    if (!latestEditingAssistantMessageId) return;
    if (lastAutoOpenedMessageRef.current === latestEditingAssistantMessageId) return;
    const latestFiles = modifiedFiles.filter(
      (file) => file.assistantMessageId === latestEditingAssistantMessageId,
    );
    if (latestFiles.some((file) => file.status === "running")) return;
    const changedFile = latestFiles.find(
      (file) => file.status === "ok" && liveEditToolCallIdsRef.current.has(file.toolCallId),
    );
    if (!changedFile) return;
    lastAutoOpenedMessageRef.current = latestEditingAssistantMessageId;
    if (!runtime.autoOpenModifiedFiles) return;
    bridgeSend({
      type: "chat/openFile",
      path: changedFile.path,
      line: changedFile.line,
      automatic: true,
    });
  }, [latestEditingAssistantMessageId, modifiedFiles, runtime.autoOpenModifiedFiles]);

  const dismissModifiedFiles = useStableCallback(() => {
    setDismissedAtAssistantMessageId(latestEditingAssistantMessageId);
  });

  const dismissQueued = useStableCallback((id: string) => {
    setQueued((q) => q.filter((m) => m.id !== id));
  });

  const clearAllQueued = useStableCallback(() => {
    bridgeSend({ type: "chat/clearQueue", requestId: createChatUid() });
  });

  const restoreBlockedCommand = useStableCallback((composer?: ComposerLocalCallbacks) => {
    const action = blockedAction;
    if (!action) return;
    const restored = `! ${action.command}`.trim();
    composer?.setDraft?.(restored);
    setBlockedAction(null);
    setMode("code");
    composer?.focusComposer?.();
  });

  const copyBlockedCommand = useStableCallback(async (): Promise<void> => {
    const action = blockedAction;
    if (!action) return;
    const text = `! ${action.command}`.trim();
    try {
      await navigator.clipboard.writeText(text);
      toast.success("Command copied");
    } catch {
      toast.error("Copy failed", "Could not copy the blocked command.");
    }
  });

  const toggleIncludeActiveFileContext = useStableCallback((composer?: ComposerLocalCallbacks) => {
    const next = !includeActiveFileContext;
    setIncludeActiveFileContext(next);
    bridgeSend({
      type: "chat/setIncludeActiveFileContext",
      requestId: createChatUid(),
      enabled: next,
    });
    composer?.focusComposer?.();
  });

  const selectModel = useStableCallback((model: AgentModel, composer?: ComposerLocalCallbacks) => {
    bridgeSend({
      type: "chat/setModel",
      requestId: createChatUid(),
      provider: model.provider,
      modelId: model.id,
      instanceId: model.instanceId,
      authMethod: model.authMethod,
    });
    composer?.resetPromptHistoryCursor?.();
    composer?.focusComposer?.();
  });

  const setOnboardingFlag = useStableCallback((key: keyof OnboardingFlags, value: boolean) => {
    bridgeSend({ type: "chat/setOnboardingFlag", key, value });
    setOnboardingFlags((flags) => ({ ...flags, [key]: value }));
  });

  const setAfxCommandSuggestVisible = useStableCallback((value: boolean) => {
    setAfxCommandSuggestVisibleState(value);
    if (!value) pendingAfxCommandSuggestRef.current = false;
  });

  const setAfxCommandSuggestDismissed = useStableCallback((value: boolean) => {
    setAfxCommandSuggestDismissedState(value);
    if (value) setAfxCommandSuggestVisibleState(false);
  });

  const dismissComposerPanel = useStableCallback((id: string) => {
    if (id === "modified-files") {
      setDismissedAtAssistantMessageId(latestEditingAssistantMessageId);
      return;
    }
    if (id === "doc-actions") {
      setDismissedDocActionsStrip(true);
      return;
    }
    if (id === "afx-command-suggest") {
      setAfxCommandSuggestDismissed(true);
      return;
    }
    if (id === "blocked-command") {
      setBlockedAction(null);
    }
  });

  const startCompact = useStableCallback(
    (composer?: ComposerLocalCallbacks, customInstructions?: string) => {
      if (isCompacting) return;
      setCompactionActive(true);
      const trimmedInstructions = customInstructions?.trim();
      bridgeSend({
        type: "chat/compact",
        requestId: createChatUid(),
        ...(trimmedInstructions ? { customInstructions: trimmedInstructions } : {}),
      });
      toast.info("Compacting session…");
      composer?.focusComposer?.();
    },
  );

  const renameSession = useStableCallback((name: string) => {
    const trimmed = name.trim();
    if (trimmed.length === 0) return;
    bridgeSend({ type: "chat/renameSession", requestId: createChatUid(), name: trimmed });
  });

  const exportSession = useStableCallback(() => {
    bridgeSend({ type: "chat/exportSession", requestId: createChatUid() });
  });

  const restartAgent = useStableCallback((composer?: ComposerLocalCallbacks) => {
    recoveryActions?.onRestartAgent?.();
    composer?.focusComposer?.();
  });

  const dispatchSlashAction = useStableCallback((action: "chat/newSession" | "chat/abort") => {
    bridgeSend({ type: action });
  });

  // Composer-coupled actions — the actions in this group need to touch the
  // textarea, the slash/mention popover state, the prompt-history cursor, or
  // the auto-scroll behavior. None of those live on the controller (they're
  // composer-local per the State Ownership rule), so the action accepts a
  // `ComposerLocalCallbacks` bundle from the caller and pokes through it.
  const isComposerDisabledFor = useCallback(
    (draft: string): boolean => {
      const isSystem = draft.startsWith("!");
      return isCheckingAgent || isCompacting || (!isSystem && runtimeUnavailable);
    },
    [isCheckingAgent, isCompacting, runtimeUnavailable],
  );

  const submit = useStableCallback((input: ChatSubmitInput) => {
    const trimmed = input.draft.trim();
    const isCommandDraft = trimmed.startsWith("!");
    const imageAttachmentIds = imageAttachments.map((item) => item.id);
    if (
      (trimmed.length === 0 && imageAttachmentIds.length === 0) ||
      (isCommandDraft ? isCheckingAgent || isCompacting : isComposerDisabledFor(input.draft))
    ) {
      return;
    }

    // Capability gate: block image sends only when the selected model is
    // explicitly text-only. Unknown capability fails open per the agent
    // contract, and the tray stays staged so nothing is lost.
    if (
      !isCommandDraft &&
      imageAttachmentIds.length > 0 &&
      selectedModelSupportsImages(models, agentStatus.model) === false
    ) {
      toast.error("This model accepts text only — remove the attached images or switch models.");
      return;
    }

    input.composer?.clearDraft?.();
    input.composer?.closePopovers?.();
    input.composer?.resetScroll?.();
    input.composer?.resetPromptHistoryCursor?.();

    // System command: bypass LLM
    if (isCommandDraft) {
      const command = trimmed.slice(1).trimStart();
      if (command.length === 0) return;
      if (isExploreMode) {
        const requestId = createChatUid();
        activeCommandRef.current = { requestId, command };
        bridgeSend({ type: "chat/runCommand", requestId, command });
        input.composer?.focusComposer?.();
        return;
      }
      const danger = analyzeDanger(command);
      if (danger.isDangerous) {
        const requestId = createChatUid();
        pendingDangerousRef.current = { requestId, command };
        activeCommandRef.current = { requestId, command };
        bridgeSend({
          type: "chat/confirmDangerous",
          requestId,
          command,
          reason: danger.reason,
        });
        input.composer?.focusComposer?.();
        return;
      }
      const requestId = createChatUid();
      activeCommandRef.current = { requestId, command };
      bridgeSend({ type: "chat/runCommand", requestId, command });
      input.composer?.focusComposer?.();
      return;
    }

    // Normal LLM message
    const mentions = extractMentions(trimmed);
    const mentionsArg = mentions.length > 0 ? mentions : undefined;
    const imagesArg = imageAttachmentIds.length > 0 ? imageAttachmentIds : undefined;
    if (trimmed.length > 0) {
      onPromptHistoryAppend?.(trimmed);
      markAfxCommandIfCodeMode(trimmed);
    }

    if (!isStreaming) {
      setImageAttachments([]);
      bridgeSend({
        type: "chat/send",
        requestId: createChatUid(),
        content: trimmed,
        mentions: mentionsArg,
        intentSlot: latestIntentSlotRef.current,
        imageAttachmentIds: imagesArg,
      });
    } else {
      const mode: QueuedMessage["mode"] = input.followUp ? "followUp" : "steer";
      setImageAttachments([]);
      bridgeSend({
        type: mode === "steer" ? "chat/steer" : "chat/followUp",
        requestId: createChatUid(),
        content: trimmed,
        mentions: mentionsArg,
        intentSlot: latestIntentSlotRef.current,
        imageAttachmentIds: imagesArg,
      });
      setQueued((q) => [...q, { id: createChatUid(), mode, content: trimmed, sentAt: Date.now() }]);
    }
    input.composer?.focusComposer?.();
  });

  const sendNow = useStableCallback((content: string, composer?: ComposerLocalCallbacks) => {
    const trimmed = content.trim();
    if (trimmed.length === 0) return;
    // Hard guard — runtime not ready: surface in draft instead of dropping.
    if (isComposerDisabledFor(trimmed)) {
      composer?.setDraft?.(trimmed);
      composer?.focusComposer?.();
      return;
    }
    onPromptHistoryAppend?.(trimmed);
    markAfxCommandIfCodeMode(trimmed);
    const requestId = createChatUid();
    if (isStreaming) {
      bridgeSend({
        type: "chat/followUp",
        requestId,
        content: trimmed,
        intentSlot: latestIntentSlotRef.current,
      });
      setQueued((q) => [
        ...q,
        { id: createChatUid(), mode: "followUp", content: trimmed, sentAt: Date.now() },
      ]);
      return;
    }
    bridgeSend({
      type: "chat/send",
      requestId,
      content: trimmed,
      intentSlot: latestIntentSlotRef.current,
    });
  });

  const handleMemorySelect = useStableCallback(
    ({ item, composer }: ChatHandleMemorySelectInput) => {
      if (item.autoSend) {
        sendNow(item.command, composer);
      } else {
        composer?.setDraft?.(item.command);
        composer?.focusComposer?.();
      }
    },
  );

  const saveAsNote = useStableCallback(({ draft, composer }: ChatSaveAsNoteInput) => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) return;
    composer?.clearDraft?.();
    composer?.closePopovers?.();
    bridgeSend({ type: "chat/saveNote", content: trimmed });
    setNoteEvents((prev) => [
      ...prev,
      { id: createChatUid(), content: trimmed, savedAt: Date.now() },
    ]);
  });

  const selectImages = useStableCallback(() => {
    const requestId = createChatUid();
    pendingImageSelectRef.current = requestId;
    bridgeSend({ type: "chat/selectImages", requestId });
  });

  const attachImageFiles = useStableCallback((files: readonly File[]) => {
    const images = files.filter((file) => file.type.startsWith("image/"));
    if (images.length === 0) return;
    const requestId = createChatUid();
    pendingImageSelectRef.current = requestId;
    void Promise.all(
      images.slice(0, 4).map(
        (file) =>
          new Promise<{ name: string; dataBase64: string } | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => {
              const result = typeof reader.result === "string" ? reader.result : "";
              const comma = result.indexOf(",");
              resolve(
                comma >= 0
                  ? { name: file.name || "pasted-image.png", dataBase64: result.slice(comma + 1) }
                  : null,
              );
            };
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(file);
          }),
      ),
    ).then((read) => {
      if (pendingImageSelectRef.current !== requestId) return;
      const ready = read.filter((item): item is { name: string; dataBase64: string } => !!item);
      if (images.length > 4) toast.info("Only the first 4 images were attached.");
      if (ready.length === 0) {
        pendingImageSelectRef.current = null;
        toast.error("Image attach failed", "The pasted image could not be read.");
        return;
      }
      bridgeSend({ type: "chat/pasteImages", requestId, images: ready });
    });
  });

  const removeImageAttachment = useStableCallback((id: string) => {
    setImageAttachments((current) => current.filter((item) => item.id !== id));
    bridgeSend({
      type: "chat/discardImages",
      requestId: createChatUid(),
      imageAttachmentIds: [id],
    });
  });

  const startNewSession = useStableCallback((input?: ChatStartNewSessionInput) => {
    bridgeSend({ type: "chat/newSession" });
    input?.composer?.clearDraft?.();
    setQueued([]);
    setCommandOutputs([]);
    setNoteEvents([]);
    setUsage(null);
    // The host clears its attachment staging map on chat/newSession; mirror
    // that here and drop any in-flight image-select round-trip.
    setImageAttachments([]);
    pendingImageSelectRef.current = null;
    usageWarningFiredRef.current = { cost: false, context: false };
    input?.composer?.resetScroll?.();
    toast.success("New session started");
    input?.composer?.focusComposer?.();
  });

  const registerDebugQueueInjection = useStableCallback(() => {
    // No-op — the controller subscribes to the dev event itself (see hook below).
  });

  // Dev-only: subscribe to the debug-panel queue injection custom event so the
  // QueueStrip/QueuePanel can be pre-populated for design iteration.
  useDebugQueueInjectionEffect(setQueued);

  // Region slices — narrow, memoized views of the controller's state shaped
  // for each visual region. Each slice memoizes on the actual fields it reads,
  // so an unrelated state change (e.g. `models` arriving) does not invalidate
  // the topbar or footer slices.
  //
  //     +----------------------+      +-------------------+
  //     | controller.state.*   | ───► |   slice.*         |
  //     | controller.actions.* |      |   (data + scoped  |
  //     +----------------------+      |    actions only)  |
  //                                   +-------------------+
  //                                              │
  //                                              ▼
  //                                   ChatTopBar / Composer* / ...
  const topBarActions = useMemo(
    () => ({
      onMemorySelect: (item: MemoryCatalogItem) => handleMemorySelect({ item }),
      onNewSession: () => startNewSession(),
      onCompact: () => startCompact(),
      onRestartAgent: () => restartAgent(),
    }),
    [handleMemorySelect, restartAgent, startCompact, startNewSession],
  );

  const topBarSlice = useMemo<TopBarSlice>(
    () => ({
      enabled: mergedFlags.topBar,
      checking: isCheckingAgent,
      status: agentStatus,
      runtime,
      actions: topBarActions,
    }),
    [agentStatus, isCheckingAgent, mergedFlags.topBar, runtime, topBarActions],
  );

  const conversationSlice = useMemo<ConversationSlice>(
    () => ({
      enabled: mergedFlags.conversationPane,
      messages,
      noteEvents,
      commandOutputs,
      hasReceivedStateSnapshot,
      hasReceivedSettingsSnapshot,
      workspaceMode,
      activeDocContext,
      runtimeUnconfigured,
      rpcEnabled,
      initialPersistedChatView,
    }),
    [
      activeDocContext,
      commandOutputs,
      hasReceivedSettingsSnapshot,
      hasReceivedStateSnapshot,
      initialPersistedChatView,
      mergedFlags.conversationPane,
      messages,
      noteEvents,
      rpcEnabled,
      runtimeUnconfigured,
      workspaceMode,
    ],
  );

  const activeTool = useMemo<ChatToolView | null>(() => {
    if (!isStreaming) return null;
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const item = messages[index];
      if (!item || item.role === "user") return null;
      if (item.role !== "assistant") continue;
      const tools = item.tools ?? [];
      for (let toolIndex = tools.length - 1; toolIndex >= 0; toolIndex -= 1) {
        const tool = tools[toolIndex];
        if (tool?.status === "running") return tool;
      }
      return null;
    }
    return null;
  }, [isStreaming, messages]);

  const composerActivitySlice = useMemo<ComposerActivitySlice>(
    () => ({
      enabled: mergedFlags.composerActivityBar,
      thinking,
      isStreaming,
      activeTool,
      isSystemCommand: (draft: string) => draft.startsWith("!"),
    }),
    [activeTool, isStreaming, mergedFlags.composerActivityBar, thinking],
  );

  const composerSlice = useMemo<ComposerSlice>(
    () => ({
      enabled: mergedFlags.composerDock,
      dockEnabled: mergedFlags.composerDock,
      activityBarEnabled: mergedFlags.composerActivityBar,
      attachmentTrayEnabled: mergedFlags.composerAttachmentTray,
      panelStackEnabled: mergedFlags.composerPanelStack,
      slashCommandPopoverEnabled: mergedFlags.slashCommandPopover,
      fileMentionPopoverEnabled: mergedFlags.fileMentionPopover,
      workspaceMode,
      models,
      commands,
      files,
      selectedModel: agentStatus.model,
      thinkingLevel: runtime.thinkingLevel,
      availableThinkingLevels: runtime.availableThinkingLevels,
      attachments: imageAttachments,
      includeActiveFileContext,
      hasActiveFile: activeFileContext != null,
      activeFileDisplayName,
      activeFileDisplayPath,
      customProviderLabels,
      isStreaming,
      isCompacting,
      runtimeUnavailable,
      runtimeUnconfigured,
      rpcEnabled,
    }),
    [
      activeFileContext,
      activeFileDisplayName,
      activeFileDisplayPath,
      agentStatus.model,
      commands,
      customProviderLabels,
      files,
      imageAttachments,
      includeActiveFileContext,
      isCompacting,
      isStreaming,
      mergedFlags.composerActivityBar,
      mergedFlags.composerAttachmentTray,
      mergedFlags.composerDock,
      mergedFlags.composerPanelStack,
      mergedFlags.fileMentionPopover,
      mergedFlags.slashCommandPopover,
      models,
      rpcEnabled,
      runtime.thinkingLevel,
      runtime.availableThinkingLevels,
      runtimeUnavailable,
      runtimeUnconfigured,
      workspaceMode,
    ],
  );

  const usageWarningActive = useMemo(() => {
    if (!usage) return false;
    const crossed = crossedUsageThresholds(readUsageWarningConfig(), {
      cost: usage.cost,
      contextPercent: usage.contextUsage?.percent ?? null,
    });
    return crossed.cost || crossed.context;
  }, [usage]);

  const footerSlice = useMemo<FooterSlice>(
    () => ({
      enabled: mergedFlags.composerDock,
      usageStatsEnabled: mergedFlags.composerFooterUsageStats,
      usage,
      usageWarningActive,
      isCheckingAgent,
      runtimeUnavailable,
      runtimeUnconfigured,
      isStreaming,
      rpcEnabled,
      agentPhase: agentStatus.phase,
      workspaceMode,
      intentLabel: activeIntentLabel !== "Default" ? activeIntentLabel : null,
      onPiWarningClick: recoveryActions?.onOpenSettings,
    }),
    [
      activeIntentLabel,
      agentStatus.phase,
      isCheckingAgent,
      isStreaming,
      mergedFlags.composerDock,
      mergedFlags.composerFooterUsageStats,
      recoveryActions?.onOpenSettings,
      rpcEnabled,
      runtimeUnavailable,
      runtimeUnconfigured,
      usage,
      usageWarningActive,
      workspaceMode,
    ],
  );

  const historySlice = useMemo<HistorySlice>(
    () => ({ enabled: mergedFlags.chatHistory, historyStore }),
    [mergedFlags.chatHistory, historyStore],
  );

  const slices = useMemo<ChatControllerRegionSlices>(
    () => ({
      topBar: topBarSlice,
      conversation: conversationSlice,
      composer: composerSlice,
      composerActivity: composerActivitySlice,
      footer: footerSlice,
      history: historySlice,
    }),
    [
      composerActivitySlice,
      composerSlice,
      conversationSlice,
      footerSlice,
      historySlice,
      topBarSlice,
    ],
  );

  // Builds panel bodies in their visible order; ComposerPanel supplies chrome.
  const composerPanelStackConfig = useMemo<ComposerPanelStackConfig>(() => {
    const panels: ComposerPanelDefinition[] = [];
    const docActionsVisible = !dismissedDocActionsStrip && activeDocContext.docKind != null;

    // Queue dismisses rows; blocked-command warnings stay expanded.
    // @see docs/specs/211-app-chat-composer/spec.md [FR-4] [FR-10] [FR-13] [FR-15]

    // 1. Files
    if (filesPanelVisible) {
      panels.push({
        id: "modified-files",
        zone: "context",
        title: "Modified",
        count: modifiedFiles.length,
        tone: "neutral",
        visible: true,
        collapsible: true,
        defaultCollapsedKey: latestEditingAssistantMessageId ?? undefined,
        dismissible: true,
        component: FilesPanelBody as ComponentType<unknown>,
        props: {
          files: modifiedFiles,
          onOpenFile: handleOpenModifiedFile,
          onOpenPreview: handleOpenAfxPreview,
          onOpenGitChanges: handleOpenGitChanges,
          onOpenWorkbench: handleOpenWorkbench,
          onCommand: (command: string, mode?: "insert" | "send") => {
            if (mode === "send") {
              sendNow(command, composerLocal);
              return;
            }
            composerLocal?.setDraft?.(command);
          },
        },
      });
    }

    // 2. Queue: collapsible only; row-level dismiss lives inside QueueRow.
    if (queued.length > 0) {
      panels.push({
        id: "queue",
        zone: "feedback",
        title: "Queued",
        count: queued.length,
        tone: "neutral",
        visible: true,
        collapsible: true,
        actions: <QueueClearAllAction onClearAll={clearAllQueued} />,
        component: QueuePanel as ComponentType<unknown>,
        props: { queued, onDismiss: dismissQueued },
      });
    }

    // 3. Blocked command: dismissible, not collapsible.
    if (blockedAction) {
      panels.push({
        id: "blocked-command",
        zone: "workflow",
        title: "Blocked command",
        tone: "warning",
        visible: true,
        dismissible: true,
        actions: (
          <button
            type="button"
            onClick={() => restoreBlockedCommand(composerLocal)}
            className="inline-flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-[10px] text-muted-foreground/80 hover:bg-muted hover:text-foreground"
          >
            Switch to Code
          </button>
        ),
        component: BlockedCommandPanelBody as ComponentType<unknown>,
        props: { action: blockedAction, onCopyCommand: copyBlockedCommand },
      });
    }

    // 4. Intent: Code/Explore only; Spec keeps doc-actions/spec-stepper framing.
    const previewAction = activePreviewPath ? (
      <AfxPreviewHeaderAction path={activePreviewPath} onOpen={handleOpenAfxPreview} />
    ) : null;

    if (isIntentParentMode(workspaceMode)) {
      panels.push({
        id: "intent",
        zone: "workflow",
        title: <IntentStripTitle />,
        tone: workspaceMode === "explore" ? "warning" : "brand",
        visible: true,
        collapsible: true,
        defaultCollapsed: intentMinimized,
        defaultCollapsedKey: intentMinimized ? "settings-minimized" : "settings-expanded",
        forcedCollapsed: docActionsVisible,
        dismissible: false,
        headerExtras: ({ collapsed }) => (
          <IntentStripHeaderExtras
            parentMode={workspaceMode}
            slot={intentSlot}
            onSlotChange={setIntentSlot}
            collapsed={collapsed}
            previewAction={docActionsVisible ? null : previewAction}
          />
        ),
        onCollapsedChange: setIntentMinimized,
        component: IntentStrip as ComponentType<unknown>,
        props: {
          parentMode: workspaceMode,
          slot: intentSlot,
          onSlotChange: setIntentSlot,
        },
      });
    }

    // 5. Doc-actions (when not dismissed and an AFX doc is active with actions)
    //
    // Memory is not duplicated in this panel header.
    if (docActionsVisible) {
      const switchToSpecAction =
        workspaceMode === "spec" ? null : (
          <ComposerHeaderActionButton
            aria-label="Switch to Spec"
            tooltip="Switch to Spec mode for the action rail, stage tracker, and approval workflow."
            onClick={() => {
              setMode("spec");
              setOnboardingFlag("specModeOfferDismissed", true);
            }}
          >
            Switch to Spec
          </ComposerHeaderActionButton>
        );
      panels.push({
        id: "doc-actions",
        zone: "workflow",
        title: <ChatDocActionsPanelTitle docContext={activeDocContext} />,
        tone: "neutral",
        visible: true,
        collapsible: true,
        dismissible: true,
        actions:
          previewAction || switchToSpecAction ? (
            <>
              {previewAction}
              {switchToSpecAction}
            </>
          ) : null,
        component: ChatDocActionsPanelBody as ComponentType<unknown>,
        props: {
          workspaceMode,
          docContext: activeDocContext,
          onInsert: (text: string) => composerLocal?.setDraft?.(text),
          onAutoSend: (text: string) => sendNow(text, composerLocal),
          onHostAction: dispatchHostAction,
          onOpenFile: handleOpenModifiedFile,
        },
      });
    }

    // 6. AFX command notice
    if (afxCommandSuggestVisible && !afxCommandSuggestDismissed && workspaceMode === "code") {
      panels.push({
        id: "afx-command-suggest",
        zone: "feedback",
        title: "AFX command completed",
        tone: "brand",
        visible: true,
        dismissible: true,
        actions: (
          <ComposerHeaderActionButton
            aria-label="Switch to Spec"
            tooltip="Switch to Spec mode for the action rail, stage tracker, and approval workflow."
            onClick={() => {
              setMode("spec");
              setAfxCommandSuggestVisible(false);
            }}
          >
            Switch to Spec
          </ComposerHeaderActionButton>
        ),
        component: ComposerNoticePanelBody as ComponentType<unknown>,
        props: {
          kind: "tip",
          children:
            "That command worked here. Switch to Spec mode for the action rail, stage tracker, and approval workflow.",
        },
      });
    }

    return { panels };
  }, [
    activeDocContext,
    activePreviewPath,
    afxCommandSuggestDismissed,
    afxCommandSuggestVisible,
    blockedAction,
    clearAllQueued,
    composerLocal,
    copyBlockedCommand,
    dismissQueued,
    dismissedDocActionsStrip,
    dispatchHostAction,
    filesPanelVisible,
    handleOpenAfxPreview,
    handleOpenGitChanges,
    handleOpenModifiedFile,
    handleOpenWorkbench,
    intentMinimized,
    intentSlot,
    latestEditingAssistantMessageId,
    modifiedFiles,
    queued,
    restoreBlockedCommand,
    sendNow,
    setAfxCommandSuggestVisible,
    setIntentMinimized,
    setIntentSlot,
    setMode,
    setOnboardingFlag,
    workspaceMode,
  ]);

  // Bundled `derived` object — what ChatWindow reads via `controller.derived`.
  const derived = useMemo<ChatControllerDerived>(
    () => ({
      agentStatus,
      isStreaming,
      isCompacting,
      runtimeUnavailable,
      runtimeUnconfigured,
      rpcEnabled,
      isExploreMode,
    }),
    [
      agentStatus,
      isCompacting,
      isExploreMode,
      isStreaming,
      rpcEnabled,
      runtimeUnavailable,
      runtimeUnconfigured,
    ],
  );

  // Bundled `state` object — what ChatWindow reads via `controller.state`.
  const state = useMemo<ChatControllerState>(
    () => ({
      messages,
      noteEvents,
      commandOutputs,
      runtime,
      usage,
      queued,
      workspaceMode,
      intentSlot,
      intentMinimized,
      hasReceivedStateSnapshot,
      hasReceivedSettingsSnapshot,
      internalAgentStatus,
      thinking,
      models,
      commands,
      files,
      activeFileContext,
      activeDocContext,
      customProviderLabels,
      onboardingFlags,
      blockedAction,
      includeActiveFileContext,
      dismissedDocActionsStrip,
      afxCommandSuggestVisible,
      afxCommandSuggestDismissed,
      dismissedAtAssistantMessageId,
    }),
    [
      activeDocContext,
      activeFileContext,
      afxCommandSuggestDismissed,
      afxCommandSuggestVisible,
      blockedAction,
      commandOutputs,
      commands,
      customProviderLabels,
      dismissedAtAssistantMessageId,
      dismissedDocActionsStrip,
      files,
      hasReceivedSettingsSnapshot,
      hasReceivedStateSnapshot,
      includeActiveFileContext,
      intentMinimized,
      intentSlot,
      internalAgentStatus,
      messages,
      models,
      noteEvents,
      onboardingFlags,
      queued,
      runtime,
      thinking,
      usage,
      workspaceMode,
    ],
  );

  // Bundled `actions` object — what ChatWindow invokes via `controller.actions.X`.
  const actions = useMemo<ChatControllerActions>(
    () => ({
      persistChatViewState: persistAction,
      abort,
      setMode,
      acceptHostWorkspaceMode,
      setIntentSlot,
      setIntentMinimized,
      setThinkingLevel,
      selectImages,
      attachImageFiles,
      removeImageAttachment,
      dispatchHostAction,
      submit,
      saveAsNote,
      startNewSession,
      handleMemorySelect,
      startCompact,
      renameSession,
      exportSession,
      handleOpenModifiedFile,
      handleOpenAfxPreview,
      handleOpenWorkbench,
      dismissComposerPanel,
      dismissModifiedFiles,
      dismissQueued,
      clearAllQueued,
      restoreBlockedCommand,
      copyBlockedCommand,
      toggleIncludeActiveFileContext,
      selectModel,
      setOnboardingFlag,
      setAfxCommandSuggestVisible,
      setAfxCommandSuggestDismissed,
      restartAgent,
      dispatchSlashAction,
      sendNow,
      registerDebugQueueInjection,
    }),
    [
      abort,
      acceptHostWorkspaceMode,
      clearAllQueued,
      copyBlockedCommand,
      dismissModifiedFiles,
      dismissQueued,
      dispatchHostAction,
      dispatchSlashAction,
      dismissComposerPanel,
      handleMemorySelect,
      handleOpenAfxPreview,
      handleOpenModifiedFile,
      handleOpenWorkbench,
      persistAction,
      registerDebugQueueInjection,
      restartAgent,
      removeImageAttachment,
      renameSession,
      exportSession,
      restoreBlockedCommand,
      saveAsNote,
      selectModel,
      sendNow,
      setAfxCommandSuggestDismissed,
      setAfxCommandSuggestVisible,
      setIntentMinimized,
      setIntentSlot,
      setMode,
      setOnboardingFlag,
      setThinkingLevel,
      selectImages,
      attachImageFiles,
      startCompact,
      startNewSession,
      submit,
      toggleIncludeActiveFileContext,
    ],
  );

  return useMemo(
    () => ({
      flags: mergedFlags,
      initialPersistedChatView,
      historyStore,
      bridge: STABLE_BRIDGE,
      state,
      derived,
      actions,
      slices,
      composerPanelStackConfig,
    }),
    [
      actions,
      composerPanelStackConfig,
      derived,
      initialPersistedChatView,
      mergedFlags,
      slices,
      state,
    ],
  );
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function readPersistedChatViewState(): PersistedChatViewState | null {
  const state = bridgeGetState();
  if (!state || typeof state !== "object") return null;

  const persisted = (state as PersistedWebviewState).chatView;
  if (!persisted || typeof persisted !== "object") return null;

  const messages = Array.isArray(persisted.messages)
    ? sanitizeTimelineMessages(persisted.messages)
    : [];
  const commandOutputs = Array.isArray(persisted.commandOutputs)
    ? persisted.commandOutputs.map((output) => ({ ...output }))
    : [];
  const noteEvents = Array.isArray(persisted.noteEvents)
    ? persisted.noteEvents.map((event) => ({ ...event }))
    : [];

  if (
    messages.length === 0 &&
    commandOutputs.length === 0 &&
    noteEvents.length === 0 &&
    persisted.workspaceMode == null &&
    persisted.intentSlot == null
  ) {
    return null;
  }

  return {
    messages,
    commandOutputs,
    noteEvents,
    workspaceMode: persisted.workspaceMode,
    intentSlot: normalizeIntentSlot(persisted.intentSlot),
    dismissedAtAssistantMessageId: persisted.dismissedAtAssistantMessageId ?? null,
  };
}

function resolveSettingsIntentState(
  snapshot: SettingsIntentSnapshot | undefined,
): ComposerIntentState {
  if (snapshot?.effective) return snapshot.effective;
  const legacy = snapshot as unknown as Partial<ComposerIntentState> | undefined;
  return {
    slot: normalizeIntentSlot(legacy?.slot),
    minimized: legacy?.minimized === true,
  };
}

function sanitizeTimelineMessages(messages: readonly ChatTimelineItem[]): ChatTimelineItem[] {
  return messages.map(sanitizeTimelineMessage);
}

function sanitizeTimelineMessage(message: ChatTimelineItem): ChatTimelineItem {
  if (!("content" in message) || message.role !== "assistant") return { ...message };
  return { ...message, content: stripLegacyUiActionBlocks(message.content) };
}

export function collectPromptHistory(
  messages: readonly ChatTimelineItem[],
  localHistory: readonly string[],
): string[] {
  const history: string[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const content = message.content.trim();
    if (content.length > 0 && history[history.length - 1] !== content) history.push(content);
  }
  for (const content of localHistory) {
    const trimmed = content.trim();
    if (trimmed.length > 0 && history[history.length - 1] !== trimmed) history.push(trimmed);
  }
  return history.slice(-50);
}

/**
 * Merges incoming attachments into the tray (last write wins per id) and caps
 * the tray at the newest 8. Pure — the caller applies the new list and owns
 * side effects (discard messages, overflow feedback) for `dropped` items.
 */
function dedupeImageAttachments(
  current: readonly ChatImageAttachmentView[],
  incoming: readonly ChatImageAttachmentView[],
): { attachments: ChatImageAttachmentView[]; dropped: ChatImageAttachmentView[] } {
  const byId = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, item);
  const merged = Array.from(byId.values());
  return {
    attachments: merged.slice(-8),
    dropped: merged.slice(0, Math.max(0, merged.length - 8)),
  };
}

/** Generates a unique ID for locally-created messages/events. */
export function createChatUid(): string {
  const g = globalThis as unknown as { crypto?: { randomUUID?: () => string } };
  if (g.crypto?.randomUUID) return g.crypto.randomUUID();
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function persistChatViewState(next: PersistedChatViewState | null): void {
  const state = bridgeGetState();
  const base = state && typeof state === "object" ? (state as PersistedWebviewState) : {};

  if (next) {
    bridgeSetState({ ...base, chatView: next });
    return;
  }

  const { chatView: _chatView, ...rest } = base;
  bridgeSetState(rest);
}

// Modified-files derivation lives in `lib/derive-modified-files` and is
// consumed by the controller's `deriveModifiedFiles` import.

/** Dev-only: subscribes to the debug-panel queue injection custom event. */
function useDebugQueueInjectionEffect(setQueued: Dispatch<SetStateAction<QueuedMessage[]>>): void {
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const handler = (e: Event) => {
      const items = (e as CustomEvent<{ items: { mode: "steer" | "followUp"; content: string }[] }>)
        .detail?.items;
      if (!Array.isArray(items)) return;
      const now = Date.now();
      setQueued((q) => [
        ...q,
        ...items.map((i) => ({
          id: createChatUid(),
          mode: i.mode,
          content: i.content,
          sentAt: now,
        })),
      ]);
    };
    window.addEventListener("afx:debug:inject-queue", handler);
    return () => window.removeEventListener("afx:debug:inject-queue", handler);
    // setQueued is a stable controller setter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
