/**
 * Settings view — 6-group layout: Workspace, Runtimes, Models, Look, Experimental, Support.
 *
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1] [FR-2] [FR-3] [FR-5] [FR-6] [FR-12] [FR-13] [FR-14] [NFR-3]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-SURFACE-MAP] [DES-SETTINGS-FLOW] [DES-SETTINGS-INSTANCE-CARDS]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-SURFACE-RUNTIME] [DES-SETTINGS-COPY] [DES-SETTINGS-ONBOARDING]
 * @see docs/specs/100-package-shared/spec.md [FR-7] [FR-9]
 * @see docs/specs/229-app-workbench-canvas/spec.md [FR-1] [FR-22]
 * @see docs/specs/229-app-workbench-canvas/design.md [DES-SETTINGS]
 */
import {
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  AlertTriangle,
  Brain,
  Brush,
  ChevronDown,
  Cpu,
  ExternalLink,
  FileText,
  Folder,
  Info,
  KeyRound,
  LoaderCircle,
  type LucideIcon,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  Server,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  SwatchBook,
  Zap,
} from "lucide-react";

import type {
  AfxStyleId,
  AfxThemeId,
  AgentCommand,
  AgentRuntimeStatus,
  AgentStatus,
  AgentToChat,
  IntentSlot,
  MessageOf,
  OAuthProviderId,
  OAuthStatusSnapshot,
  ProviderAuthMethod,
  QueueMode,
  SettingsSnapshot,
  ThinkingLevel,
  WorkbenchViewId,
  WorkspaceMode,
} from "@afx/shared";
import type { CustomProviderPreset, CustomProviderSummary } from "@afx/shared";
import {
  PRESET_CUSTOM_BLANK,
  WORKBENCH_VISIBILITY_VIEW_IDS,
  createCheckingAgentRuntimeStatus,
  getIntentPrompt,
  normalizeIntentSlot,
} from "@afx/shared";
import { Badge } from "@afx/ui/components/badge";
import { Button } from "@afx/ui/components/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@afx/ui/components/card";
import { Input } from "@afx/ui/components/input";
import { Label } from "@afx/ui/components/label";
import { NativeSelect, NativeSelectOption } from "@afx/ui/components/native-select";
import { RadioGroup, RadioGroupItem } from "@afx/ui/components/radio-group";
import { Switch } from "@afx/ui/components/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@afx/ui/components/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@afx/ui/components/tooltip";
import { cn } from "@afx/ui/lib/utils";

import { type AgentRecoveryActions, AgentRecoveryCard } from "../components/agent-recovery-card";
import { CustomModelCard } from "../components/custom-model-card";
import {
  CustomProviderForm,
  type CustomProviderFormSubmit,
} from "../components/custom-provider-form";
import { PresetPicker } from "../components/preset-picker";
import { ProviderCard } from "../components/provider-card";
import { displayCommandName } from "../components/slash-popup";
import { toast } from "../components/toast";
import { bridgeOn, bridgeSend } from "../lib/bridge";
import { formatIntentPromptBadge, formatIntentPromptTitle } from "../lib/intent-copy";
import {
  CONNECT,
  EXPERIMENTAL,
  HEADER,
  LOOK,
  MODELS,
  RUNTIMES,
  SUPPORT,
  WORKSPACE,
} from "../lib/settings-copy";
import type { SettingsOpenTarget } from "../lib/settings-navigation";
import { applyRuntimeAppearance } from "../lib/theme-preview";
import {
  type UsageWarningConfig,
  readUsageWarningConfig,
  writeUsageWarningConfig,
} from "../lib/usage-warning";

type RuntimeSettings = Pick<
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
>;

const ACTIONS = [
  { name: "/new", description: "New session", message: "chat/newSession" as const },
  { name: "/abort", description: "Abort active run", message: "chat/abort" as const },
];

const THINKING_LEVELS: ReadonlyArray<{ value: ThinkingLevel; label: string }> = [
  { value: "off", label: RUNTIMES.thinkingOff.label },
  { value: "minimal", label: RUNTIMES.thinkingMinimal.label },
  { value: "low", label: RUNTIMES.thinkingLow.label },
  { value: "medium", label: RUNTIMES.thinkingMedium.label },
  { value: "high", label: RUNTIMES.thinkingHigh.label },
  { value: "xhigh", label: RUNTIMES.thinkingXhigh.label },
  { value: "max", label: RUNTIMES.thinkingMax.label },
];

function thinkingLevelOptions(
  availableThinkingLevels: readonly ThinkingLevel[] | undefined,
): ReadonlyArray<{ value: ThinkingLevel; label: string }> {
  if (!availableThinkingLevels || availableThinkingLevels.length === 0) return THINKING_LEVELS;
  const available = new Set<ThinkingLevel>(availableThinkingLevels);
  return THINKING_LEVELS.filter((option) => available.has(option.value));
}

const QUEUE_MODES: ReadonlyArray<{ value: QueueMode; label: string }> = [
  { value: "all", label: `${RUNTIMES.steeringAll.label} — ${RUNTIMES.steeringAll.description}` },
  { value: "one-at-a-time", label: RUNTIMES.steeringOne.label },
];

/** 6-group navigation — replaces the previous 9-section nav. */
const SETTINGS_SECTIONS = [
  { id: "workspace", label: "Workspace", shortLabel: "Work" },
  { id: "runtimes", label: "Runtimes", shortLabel: "Run" },
  { id: "models", label: "Models", shortLabel: "Mdl" },
  { id: "look", label: "Look", shortLabel: "Look" },
  { id: "experimental", label: "Experimental", shortLabel: "Exp" },
  { id: "support", label: "Support", shortLabel: "Help" },
] as const;

type SectionId = (typeof SETTINGS_SECTIONS)[number]["id"];

type ProviderFilter = "all" | "ready" | "needs-key";
type SettingsProvider = SettingsSnapshot["providers"][number];

/**
 * In-flight OAuth sign-in progress for one provider, mirrored from the redacted
 * `oauth/progress` event. Presentational only — no `access`/`refresh` ever reach
 * the webview; device-code `userCode`/`verificationUri` are non-secret.
 *
 * @see docs/specs/218-app-chat-provider-settings/spec.md [FR-1] [FR-2] [FR-4] [FR-6] [NFR-1] [NFR-2]
 * @see docs/specs/218-app-chat-provider-settings/design.md [DES-UI] [DES-API]
 */
type OAuthProgressView = Omit<MessageOf<AgentToChat, "oauth/progress">, "type">;

const PROVIDER_FILTERS: ReadonlyArray<{ value: ProviderFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "ready", label: "Ready" },
  { value: "needs-key", label: "Needs key" },
];

const SUBSCRIPTION_PROVIDER_IDS = [
  "anthropic",
  "openai-codex",
  "github-copilot",
  "kimi-coding",
  "openrouter",
  "xai",
] as const;
const SUBSCRIPTION_PROVIDER_ID_SET = new Set<string>(SUBSCRIPTION_PROVIDER_IDS);
const QUICK_SUBSCRIPTION_PROVIDER_IDS = SUBSCRIPTION_PROVIDER_IDS;
const QUICK_HOSTED_PROVIDER_IDS = ["openai", "google", "deepseek", "openrouter"];

function isProviderReady(provider: SettingsProvider): boolean {
  return (
    provider.state === "configured" ||
    provider.state === "no-key-needed" ||
    provider.subscriptionConnected === true
  );
}

function isSubscriptionAccountProvider(provider: SettingsProvider): boolean {
  return provider.oauthCapable === true || SUBSCRIPTION_PROVIDER_ID_SET.has(provider.id);
}

const DEFAULT_TELEMETRY_SETTINGS: SettingsSnapshot["telemetry"] = {
  enabled: true,
  effectiveEnabled: true,
  vscodeTelemetryEnabled: true,
};

const DEFAULT_EXPERIMENTAL_SETTINGS: NonNullable<SettingsSnapshot["experimental"]> = {
  canvasEnabled: false,
  canvasPath: ".afx/project.canvas",
  workbenchHiddenViews: [],
  blueprintEnabled: false,
};

const WORKBENCH_VIEW_LABELS: Record<WorkbenchViewId, string> = {
  workbench: "SDD Studio",
  pipeline: "Pipeline",
  documents: "Documents",
  analytics: "Analytics",
  journal: "Journal",
  board: "Board",
  notes: "Notes",
  canvas: "Canvas",
};

const HIDEABLE_WORKBENCH_VIEW_IDS: readonly WorkbenchViewId[] = WORKBENCH_VISIBILITY_VIEW_IDS;

const DEFAULT_CONTEXT_SETTINGS: SettingsSnapshot["context"] = {
  includeActiveFileContext: true,
};

const DEFAULT_INTENT_STATE = { slot: 1 as IntentSlot, minimized: false };
const DEFAULT_INTENT_SETTINGS: SettingsSnapshot["intent"] = {
  effective: DEFAULT_INTENT_STATE,
  global: DEFAULT_INTENT_STATE,
  hasWorkspaceOverride: false,
};

/**
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1]
 * @see docs/specs/214-app-chat-settings/design.md [DES-DATA]
 */
export interface SettingsProps {
  agentStatus?: AgentRuntimeStatus;
  recoveryActions?: AgentRecoveryActions;
  isCheckingAgent?: boolean;
  onInsertCommand?: (commandText: string) => void;
  openTarget?: SettingsOpenTarget | null;
  onOpenTargetConsumed?: () => void;
}

/**
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1] [FR-2] [FR-12] [NFR-3]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-SURFACE-MAP] [DES-SETTINGS-FLOW] [DES-SETTINGS-ONBOARDING]
 */
export default function Settings({
  agentStatus = createCheckingAgentRuntimeStatus(),
  recoveryActions,
  isCheckingAgent = false,
  onInsertCommand,
  openTarget,
  onOpenTargetConsumed,
}: SettingsProps) {
  const [snapshot, setSnapshot] = useState<SettingsSnapshot | null>(null);
  const [commands, setCommands] = useState<AgentCommand[]>([]);
  const [runtime, setRuntime] = useState<RuntimeSettings>({});
  const [activeSection, setActiveSection] = useState<SectionId>("workspace");
  const [modelsSubTab, setModelsSubTab] = useState<"builtin" | "custom">("builtin");
  const [customModelsTrack, setCustomModelsTrack] = useState<"sdk" | "rpc">("sdk");
  const [providerFilter, setProviderFilter] = useState<ProviderFilter>("all");
  const [providerSearch, setProviderSearch] = useState("");
  const [expandedProvider, setExpandedProvider] = useState<string | null>(null);
  const [focusProviderKey, setFocusProviderKey] = useState<string | null>(null);
  // @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-CUSTOM-MODELS]
  type CustomSdkMode =
    | { kind: "list" }
    | { kind: "preset" }
    | { kind: "edit"; providerId: string }
    | { kind: "create"; preset: CustomProviderPreset };
  const [customSdkMode, setCustomSdkMode] = useState<CustomSdkMode>({ kind: "list" });
  const [customSdkBusy, setCustomSdkBusy] = useState(false);
  const [customSdkError, setCustomSdkError] = useState<string | null>(null);

  // ─── OAuth provider state (redacted, render-only) ─────────────────────────
  // Local per-provider OAuth state keyed by provider id. `oauthStatus` holds the
  // terminal redacted snapshot from `oauth/status`; `oauthProgress` holds the
  // in-flight phase from `oauth/progress` (cleared on terminal status). Only
  // booleans/method/expiry-delta/safe-meta cross the bridge — never tokens.
  // @see docs/specs/218-app-chat-provider-settings/spec.md [FR-1] [FR-2] [FR-4] [FR-6] [NFR-1] [NFR-2]
  // @see docs/specs/218-app-chat-provider-settings/design.md [DES-UI] [DES-API]
  const [oauthStatus, setOauthStatus] = useState<Record<string, OAuthStatusSnapshot>>({});
  const [oauthProgress, setOauthProgress] = useState<Record<string, OAuthProgressView>>({});
  const [oauthError, setOauthError] = useState<Record<string, string>>({});

  const pendingRuntimeMutations = useRef<Map<string, string>>(new Map());
  const pendingModeMutations = useRef<Map<string, string>>(new Map());
  const pendingIntentMutations = useRef<Map<string, string>>(new Map());
  const pendingAppearanceMutations = useRef<Map<string, string>>(new Map());
  const pendingProviderMutations = useRef<Map<string, string>>(new Map());
  const pendingContextMutations = useRef<Map<string, string>>(new Map());
  const pendingTelemetryMutations = useRef<Map<string, string>>(new Map());
  const pendingExperimentalMutations = useRef<Map<string, string>>(new Map());
  const pendingVisibilityRollbacks = useRef<Map<string, WorkbenchViewId[]>>(new Map());
  const pendingSkillsMutations = useRef<Map<string, string>>(new Map());
  const skills = snapshot?.skills;
  const workspaceTrustNeedsDecision = Boolean(
    skills &&
    skills.projectTrust === "ask" &&
    skills.effectiveProjectTrust === "ignore" &&
    skills.workspacePaths.some((entry) => entry.exists),
  );

  useEffect(() => {
    const offs = [
      bridgeOn("agent/settingsSnapshot", (msg) => {
        setSnapshot(msg.snapshot);
        const contextLabel = pendingContextMutations.current.get(msg.requestId);
        if (contextLabel) {
          pendingContextMutations.current.delete(msg.requestId);
          toast.success(contextLabel);
        }
        const label = pendingProviderMutations.current.get(msg.requestId);
        if (label) {
          pendingProviderMutations.current.delete(msg.requestId);
          toast.success(label);
        }
        const modeLabel = pendingModeMutations.current.get(msg.requestId);
        if (modeLabel) {
          pendingModeMutations.current.delete(msg.requestId);
          toast.success(modeLabel);
        }
        const intentLabel = pendingIntentMutations.current.get(msg.requestId);
        if (intentLabel) {
          pendingIntentMutations.current.delete(msg.requestId);
          toast.success(intentLabel);
        }
        const telemetryLabel = pendingTelemetryMutations.current.get(msg.requestId);
        if (telemetryLabel) {
          pendingTelemetryMutations.current.delete(msg.requestId);
          toast.success(telemetryLabel);
        }
        const experimentalLabel = pendingExperimentalMutations.current.get(msg.requestId);
        if (experimentalLabel) {
          pendingExperimentalMutations.current.delete(msg.requestId);
          pendingVisibilityRollbacks.current.delete(msg.requestId);
          toast.success(experimentalLabel);
        }
        const skillsLabel = pendingSkillsMutations.current.get(msg.requestId);
        if (skillsLabel) {
          pendingSkillsMutations.current.delete(msg.requestId);
          toast.success(skillsLabel);
        }
      }),
      // Terminal redacted OAuth status — drives the provider card's connected /
      // active-method state and clears any in-flight progress for that provider.
      // The snapshot carries booleans/method/expiry/safe-meta only.
      // @see docs/specs/218-app-chat-provider-settings/spec.md [FR-1] [FR-2] [FR-4] [FR-6] [NFR-1] [NFR-2]
      bridgeOn("oauth/status", (msg) => {
        const provider = msg.status.provider;
        setOauthStatus((prev) => ({ ...prev, [provider]: msg.status }));
        setOauthProgress((prev) => {
          if (!(provider in prev)) return prev;
          const next = { ...prev };
          delete next[provider];
          return next;
        });
        setOauthError((prev) => {
          const hadError = provider in prev;
          if (msg.ok) {
            if (!hadError) return prev;
            const next = { ...prev };
            delete next[provider];
            return next;
          }
          return { ...prev, [provider]: msg.error ?? "Sign-in failed" };
        });
      }),
      // In-flight sign-in progress (waiting/paste-code/device-code/exchanging).
      // Terminal phases are cleared so only the `oauth/status` result persists.
      // Carries non-secret userCode/verificationUri/message only.
      // @see docs/specs/218-app-chat-provider-settings/spec.md [FR-1] [FR-2] [FR-4] [FR-6] [NFR-1] [NFR-2]
      bridgeOn("oauth/progress", (msg) => {
        const { type: _type, ...view } = msg;
        void _type;
        const provider = msg.provider;
        if (msg.phase === "done" || msg.phase === "cancelled") {
          setOauthProgress((prev) => {
            if (!(provider in prev)) return prev;
            const next = { ...prev };
            delete next[provider];
            return next;
          });
          return;
        }
        setOauthProgress((prev) => ({ ...prev, [provider]: view }));
        if (msg.phase === "error") {
          setOauthError((prev) => ({ ...prev, [provider]: msg.message ?? "Sign-in failed" }));
        }
      }),
      bridgeOn("agent/appearanceUpdated", (msg) => {
        setSnapshot((prev) => (prev ? { ...prev, appearance: msg.appearance } : prev));
        applyRuntimeAppearance(msg.appearance.theme, msg.appearance.style);
        const label = pendingAppearanceMutations.current.get(msg.requestId);
        if (label) {
          pendingAppearanceMutations.current.delete(msg.requestId);
          toast.success(label);
        }
      }),
      bridgeOn("agent/commands", (msg) => setCommands(msg.commands)),
      bridgeOn("agent/runtimeSettings", (msg) => {
        setRuntime(msg.settings);
        if (!msg.requestId) return;
        const label = pendingRuntimeMutations.current.get(msg.requestId);
        if (label) {
          pendingRuntimeMutations.current.delete(msg.requestId);
          toast.success(label);
        }
      }),
      bridgeOn("chat/error", (msg) => {
        if (!msg.requestId) return;
        const runtimeLabel = pendingRuntimeMutations.current.get(msg.requestId);
        const appearanceLabel = pendingAppearanceMutations.current.get(msg.requestId);
        const providerLabel = pendingProviderMutations.current.get(msg.requestId);
        const contextLabel = pendingContextMutations.current.get(msg.requestId);
        const modeLabel = pendingModeMutations.current.get(msg.requestId);
        const intentLabel = pendingIntentMutations.current.get(msg.requestId);
        const telemetryLabel = pendingTelemetryMutations.current.get(msg.requestId);
        const experimentalLabel = pendingExperimentalMutations.current.get(msg.requestId);
        const skillsLabel = pendingSkillsMutations.current.get(msg.requestId);
        const label =
          runtimeLabel ??
          appearanceLabel ??
          providerLabel ??
          contextLabel ??
          intentLabel ??
          modeLabel ??
          telemetryLabel ??
          experimentalLabel ??
          skillsLabel;
        if (!label) return;
        pendingRuntimeMutations.current.delete(msg.requestId);
        pendingAppearanceMutations.current.delete(msg.requestId);
        pendingProviderMutations.current.delete(msg.requestId);
        pendingContextMutations.current.delete(msg.requestId);
        pendingIntentMutations.current.delete(msg.requestId);
        pendingModeMutations.current.delete(msg.requestId);
        pendingTelemetryMutations.current.delete(msg.requestId);
        pendingExperimentalMutations.current.delete(msg.requestId);
        const visibilityRollback = pendingVisibilityRollbacks.current.get(msg.requestId);
        pendingVisibilityRollbacks.current.delete(msg.requestId);
        if (visibilityRollback) {
          setSnapshot((previous) =>
            previous
              ? {
                  ...previous,
                  experimental: {
                    ...(previous.experimental ?? DEFAULT_EXPERIMENTAL_SETTINGS),
                    workbenchHiddenViews: visibilityRollback,
                  },
                }
              : previous,
          );
        }
        pendingSkillsMutations.current.delete(msg.requestId);
        toast.error(`${label} failed`, msg.message);
      }),
    ];
    bridgeSend({ type: "chat/getSettingsSnapshot", requestId: uid() });
    bridgeSend({ type: "chat/getCommands", requestId: uid() });
    bridgeSend({ type: "chat/getState" });
    return () => offs.forEach((off) => off());
  }, []);

  const groups = useMemo(() => groupCommands(commands), [commands]);
  const skillCount = commands.length + ACTIONS.length;
  const runtimeUnconfigured = agentStatus.runtimeConfigured === false;
  const runtimeUnavailable =
    !runtimeUnconfigured && (agentStatus.phase === "disconnected" || agentStatus.phase === "error");
  const runtimeControlsDisabled = isCheckingAgent || runtimeUnavailable || runtimeUnconfigured;
  const snapshotProviders = snapshot?.providers;
  const telemetrySettings = snapshot?.telemetry ?? DEFAULT_TELEMETRY_SETTINGS;
  const experimentalSettings = snapshot?.experimental ?? DEFAULT_EXPERIMENTAL_SETTINGS;
  const contextSettings = snapshot?.context ?? DEFAULT_CONTEXT_SETTINGS;
  const activeMode = snapshot?.mode?.active ?? "code";
  const activeIntentParent = activeMode === "explore" ? "explore" : "code";
  const intentSettings = snapshot?.intent ?? DEFAULT_INTENT_SETTINGS;
  const activeIntentSlot = normalizeIntentSlot(intentSettings.effective.slot);
  const intentMinimized = intentSettings.effective.minimized;
  const intentScope = intentSettings.hasWorkspaceOverride ? "workspace" : "global";
  const intentScopeText = intentSettings.hasWorkspaceOverride
    ? "Workspace override active"
    : "Using global default";
  const providers = useMemo(() => snapshotProviders ?? [], [snapshotProviders]);
  const customProviderCount = snapshot?.customModels?.piSdk.providers.length ?? 0;
  const providerStats = useMemo(() => {
    return providers.reduce(
      (stats, provider) => {
        const ready = isProviderReady(provider);
        return {
          total: stats.total + 1,
          ready: stats.ready + (ready ? 1 : 0),
          needsKey: stats.needsKey + (!ready ? 1 : 0),
          models: stats.models + provider.modelCount,
        };
      },
      { total: 0, ready: 0, needsKey: 0, models: 0 },
    );
  }, [providers]);

  // Sort: connected/configured first, subscription accounts next, then the rest.
  const sortedProviders = useMemo(() => {
    return [...providers].sort((a, b) => {
      const aReady = isProviderReady(a) ? 0 : 1;
      const bReady = isProviderReady(b) ? 0 : 1;
      const aSubscription = isSubscriptionAccountProvider(a) ? 0 : 1;
      const bSubscription = isSubscriptionAccountProvider(b) ? 0 : 1;
      return (
        aReady - bReady ||
        aSubscription - bSubscription ||
        (a.displayName ?? a.name).localeCompare(b.displayName ?? b.name)
      );
    });
  }, [providers]);

  const visibleProviders = useMemo(() => {
    const search = providerSearch.trim().toLowerCase();
    return sortedProviders.filter((provider) => {
      const ready = isProviderReady(provider);
      if (providerFilter === "ready" && !ready) return false;
      if (providerFilter === "needs-key" && ready) return false;
      if (!search) return true;
      const haystack = [
        provider.id,
        provider.name,
        provider.displayName,
        provider.modelHint,
        isSubscriptionAccountProvider(provider)
          ? "subscription account chatgpt codex claude copilot"
          : "",
        ...(provider.models ?? []).map((model) => `${model.name ?? ""} ${model.id}`),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(search);
    });
  }, [providerFilter, providerSearch, sortedProviders]);

  const visibleProviderGroups = useMemo(() => {
    const subscriptionProviders = visibleProviders.filter(isSubscriptionAccountProvider);
    const apiKeyProviders = visibleProviders.filter(
      (provider) => !isSubscriptionAccountProvider(provider),
    );
    return [
      {
        id: "subscription",
        title: MODELS.subscriptionGroupTitle,
        description: MODELS.subscriptionGroupDescription,
        icon: Sparkles,
        providers: subscriptionProviders,
      },
      {
        id: "api-key",
        title: MODELS.apiKeyGroupTitle,
        description: MODELS.apiKeyGroupDescription,
        icon: KeyRound,
        providers: apiKeyProviders,
      },
    ].filter((group) => group.providers.length > 0);
  }, [visibleProviders]);

  const sdkEnabled = snapshot?.sdk?.enabled !== false;
  const rpcEnabled = snapshot?.engine.rpcEnabled ?? agentStatus.rpcEnabled === true;
  const piAgent = snapshot?.externalAgents?.find((agent) => agent.id === "pi");
  const rpcStatus = piAgent?.status ?? (rpcEnabled ? "unavailable" : "disabled");
  const configuredHostedCount = providers.filter(isProviderReady).length;
  const hasUsableRuntime =
    !runtimeUnconfigured &&
    (configuredHostedCount > 0 || customProviderCount > 0 || rpcStatus === "connected");

  function trackRuntimeMutation(label: string): string {
    const requestId = uid();
    pendingRuntimeMutations.current.set(requestId, label);
    return requestId;
  }
  function trackAppearanceMutation(label: string): string {
    const requestId = uid();
    pendingAppearanceMutations.current.set(requestId, label);
    return requestId;
  }
  function trackProviderMutation(label: string): string {
    const requestId = uid();
    pendingProviderMutations.current.set(requestId, label);
    return requestId;
  }
  function trackContextMutation(label: string): string {
    const requestId = uid();
    pendingContextMutations.current.set(requestId, label);
    return requestId;
  }
  function trackModeMutation(label: string): string {
    const requestId = uid();
    pendingModeMutations.current.set(requestId, label);
    return requestId;
  }
  function trackIntentMutation(label: string): string {
    const requestId = uid();
    pendingIntentMutations.current.set(requestId, label);
    return requestId;
  }
  function trackTelemetryMutation(label: string): string {
    const requestId = uid();
    pendingTelemetryMutations.current.set(requestId, label);
    return requestId;
  }
  function trackExperimentalMutation(label: string): string {
    const requestId = uid();
    pendingExperimentalMutations.current.set(requestId, label);
    return requestId;
  }
  function trackSkillsMutation(label: string): string {
    const requestId = uid();
    pendingSkillsMutations.current.set(requestId, label);
    return requestId;
  }

  function applyThinkingLevel(level: ThinkingLevel) {
    setRuntime((r) => ({ ...r, thinkingLevel: level }));
    bridgeSend({
      type: "chat/setThinkingLevel",
      requestId: trackRuntimeMutation(`Thinking level set to ${level}`),
      level,
    });
  }
  function applySteeringMode(mode: QueueMode) {
    setRuntime((r) => ({ ...r, steeringMode: mode }));
    bridgeSend({
      type: "chat/setSteeringMode",
      requestId: trackRuntimeMutation(`Steering mode set to ${mode}`),
      mode,
    });
  }
  function applyFollowUpMode(mode: QueueMode) {
    setRuntime((r) => ({ ...r, followUpMode: mode }));
    bridgeSend({
      type: "chat/setFollowUpMode",
      requestId: trackRuntimeMutation(`Follow-up mode set to ${mode}`),
      mode,
    });
  }
  function applyAutoCompaction(enabled: boolean) {
    setRuntime((r) => ({ ...r, autoCompactionEnabled: enabled }));
    bridgeSend({
      type: "chat/setAutoCompaction",
      requestId: trackRuntimeMutation(`Auto-compaction ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function applyAutoRetry(enabled: boolean) {
    setRuntime((r) => ({ ...r, autoRetryEnabled: enabled }));
    bridgeSend({
      type: "chat/setAutoRetry",
      requestId: trackRuntimeMutation(`Auto-retry ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function refreshSkills() {
    bridgeSend({
      type: "chat/getSettingsSnapshot",
      requestId: trackSkillsMutation("Skills refreshed"),
    });
    bridgeSend({ type: "chat/getCommands", requestId: uid() });
  }
  function setProjectTrust(value: NonNullable<SettingsSnapshot["skills"]>["projectTrust"]) {
    bridgeSend({
      type: "skills/setProjectTrust",
      requestId: trackSkillsMutation(`Project trust set to ${value}`),
      value,
    });
  }
  function createSkill() {
    bridgeSend({
      type: "skills/create",
      requestId: trackSkillsMutation("Skill created"),
    });
  }
  function applyIncludeActiveFileContext(enabled: boolean) {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            context: {
              ...(prev.context ?? DEFAULT_CONTEXT_SETTINGS),
              includeActiveFileContext: enabled,
            },
          }
        : prev,
    );
    bridgeSend({
      type: "chat/setIncludeActiveFileContext",
      requestId: trackContextMutation(`Active file context ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function applyMode(mode: WorkspaceMode) {
    setSnapshot((prev) => (prev ? { ...prev, mode: { active: mode } } : prev));
    bridgeSend({
      type: "chat/setMode",
      requestId: trackModeMutation(
        `${mode === "explore" ? "Explore" : mode === "spec" ? "Spec" : "Code"} mode selected`,
      ),
      mode,
    });
  }
  function applyIntentSlot(slot: IntentSlot) {
    const normalized = normalizeIntentSlot(slot);
    setSnapshot((prev) =>
      prev
        ? (() => {
            const current = prev.intent ?? DEFAULT_INTENT_SETTINGS;
            const effective = { ...current.effective, slot: normalized };
            return {
              ...prev,
              intent: {
                ...current,
                effective,
                global: current.hasWorkspaceOverride
                  ? current.global
                  : { ...current.global, slot: normalized },
                workspace: current.hasWorkspaceOverride
                  ? { ...(current.workspace ?? {}), slot: normalized }
                  : current.workspace,
              },
            };
          })()
        : prev,
    );
    bridgeSend({
      type: "chat/setIntentSlot",
      requestId: trackIntentMutation(
        `${getIntentPrompt(activeIntentParent, normalized).label} Intent selected`,
      ),
      slot: normalized,
    });
  }
  function applyIntentMinimized(minimized: boolean) {
    setSnapshot((prev) =>
      prev
        ? (() => {
            const current = prev.intent ?? DEFAULT_INTENT_SETTINGS;
            const effective = { ...current.effective, minimized };
            return {
              ...prev,
              intent: {
                ...current,
                effective,
                global: current.hasWorkspaceOverride
                  ? current.global
                  : { ...current.global, minimized },
                workspace: current.hasWorkspaceOverride
                  ? { ...(current.workspace ?? {}), minimized }
                  : current.workspace,
              },
            };
          })()
        : prev,
    );
    bridgeSend({
      type: "chat/setIntentMinimized",
      requestId: trackIntentMutation(`Intent strip ${minimized ? "minimized" : "expanded"}`),
      minimized,
    });
  }
  function applyIntentScope(scope: "global" | "workspace") {
    const effective = { slot: activeIntentSlot, minimized: intentMinimized };
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            intent:
              scope === "workspace"
                ? {
                    ...(prev.intent ?? DEFAULT_INTENT_SETTINGS),
                    effective,
                    workspace: effective,
                    hasWorkspaceOverride: true,
                  }
                : {
                    ...(prev.intent ?? DEFAULT_INTENT_SETTINGS),
                    effective,
                    global: effective,
                    workspace: undefined,
                    hasWorkspaceOverride: false,
                  },
          }
        : prev,
    );
    bridgeSend({
      type: "chat/setIntentScope",
      requestId: trackIntentMutation(
        scope === "workspace" ? "Workspace Intent override saved" : "Global Intent default saved",
      ),
      scope,
      slot: activeIntentSlot,
      minimized: intentMinimized,
    });
  }
  const jumpToSection = useCallback((id: SectionId) => {
    setActiveSection(id);
    document
      .getElementById(`settings-${id}`)
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

  const openConnectSetup = useCallback(() => {
    setActiveSection("workspace");
    document.getElementById("settings-connect")?.scrollIntoView({ block: "start" });
  }, []);

  const openHostedKeySetup = useCallback(
    (providerId?: string) => {
      const target =
        (providerId ? providers.find((provider) => provider.id === providerId) : undefined) ??
        QUICK_HOSTED_PROVIDER_IDS.map((id) =>
          providers.find((provider) => provider.id === id),
        ).find(
          (provider) =>
            provider && provider.state !== "configured" && provider.state !== "no-key-needed",
        ) ??
        providers.find(
          (provider) => provider.state !== "configured" && provider.state !== "no-key-needed",
        ) ??
        providers.find((provider) => provider.state === "configured");
      setModelsSubTab("builtin");
      setProviderFilter(target?.state === "configured" ? "all" : "needs-key");
      setProviderSearch("");
      if (target) {
        setExpandedProvider(target.id);
        setFocusProviderKey(target.id);
      }
      jumpToSection("models");
    },
    [jumpToSection, providers],
  );

  const openCustomEndpointSetup = useCallback(() => {
    setModelsSubTab("custom");
    setCustomModelsTrack("sdk");
    setCustomSdkMode({ kind: "create", preset: PRESET_CUSTOM_BLANK });
    jumpToSection("models");
  }, [jumpToSection]);

  const openRuntimesSetup = useCallback(() => {
    jumpToSection("runtimes");
  }, [jumpToSection]);

  useEffect(() => {
    if (!openTarget) return;

    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      if (openTarget === "connect") {
        openConnectSetup();
      } else if (openTarget === "hosted-key") {
        openHostedKeySetup();
      } else if (openTarget === "custom-provider") {
        openCustomEndpointSetup();
      } else if (openTarget === "skills") {
        jumpToSection("support");
      } else {
        openRuntimesSetup();
      }
      onOpenTargetConsumed?.();
    });

    return () => {
      cancelled = true;
    };
  }, [
    onOpenTargetConsumed,
    openConnectSetup,
    openCustomEndpointSetup,
    openHostedKeySetup,
    openRuntimesSetup,
    openTarget,
    jumpToSection,
  ]);

  function applyTheme(theme: AfxThemeId) {
    const appearance = snapshot?.appearance;
    if (!appearance) return;
    const next = { ...appearance, theme };
    setSnapshot((prev) => (prev ? { ...prev, appearance: next } : prev));
    applyRuntimeAppearance(theme, appearance.style);
    bridgeSend({
      type: "appearance/update",
      requestId: trackAppearanceMutation(`Theme set to ${theme}`),
      theme,
    });
  }
  function applyStyle(style: AfxStyleId) {
    const appearance = snapshot?.appearance;
    if (!appearance) return;
    const next = { ...appearance, style };
    setSnapshot((prev) => (prev ? { ...prev, appearance: next } : prev));
    applyRuntimeAppearance(appearance.theme, style);
    bridgeSend({
      type: "appearance/update",
      requestId: trackAppearanceMutation(`Style set to ${style}`),
      style,
    });
  }
  function saveProviderKey(
    provider: string,
    key: string | undefined,
    config?: Record<string, string>,
  ): Promise<void> {
    bridgeSend({
      type: "provider/setApiKey",
      requestId: trackProviderMutation(`${providerLabel(provider)} key saved`),
      provider,
      ...(key ? { key } : {}),
      ...(config ? { config } : {}),
    });
    return Promise.resolve();
  }
  function clearProviderKey(provider: string): Promise<void> {
    bridgeSend({
      type: "provider/clearApiKey",
      requestId: trackProviderMutation(`${providerLabel(provider)} key cleared`),
      provider,
    });
    return Promise.resolve();
  }
  function setProviderDefaultModel(provider: string, modelId: string): Promise<void> {
    bridgeSend({
      type: "provider/setDefaultModel",
      requestId: trackProviderMutation(`${providerLabel(provider)} default model updated`),
      provider,
      modelId,
    });
    return Promise.resolve();
  }

  // ─── OAuth send helpers ───────────────────────────────────────────────────
  // Each dispatches a typed `oauth/*` command with a fresh requestId. The host
  // replies asynchronously via `oauth/progress` (in-flight) and `oauth/status`
  // (terminal), wired in the effect above. We optimistically seed a `starting`
  // progress entry so the card flips to its waiting state immediately. No tokens
  // are sent or returned here — `code` in submitCode is a single-use
  // inbound authorization code/redirect URL, never a stored token.
  // @see docs/specs/218-app-chat-provider-settings/spec.md [FR-1] [FR-2] [FR-4] [FR-6] [NFR-1] [NFR-2]
  // @see docs/specs/218-app-chat-provider-settings/design.md [DES-UI] [DES-API]
  function oauthSignIn(provider: OAuthProviderId, enterpriseDomain?: string): void {
    setOauthError((prev) => {
      if (!(provider in prev)) return prev;
      const next = { ...prev };
      delete next[provider];
      return next;
    });
    setOauthProgress((prev) => ({
      ...prev,
      [provider]: { requestId: uid(), provider, phase: "starting" },
    }));
    bridgeSend({
      type: "oauth/signIn",
      requestId: uid(),
      provider,
      ...(enterpriseDomain ? { enterpriseDomain } : {}),
    });
  }
  function oauthSignOut(provider: OAuthProviderId): void {
    bridgeSend({ type: "oauth/signOut", requestId: uid(), provider });
  }
  // @see docs/specs/218-app-chat-provider-settings/spec.md [FR-1] [FR-2] [FR-4] [FR-6] [NFR-1] [NFR-2]
  function oauthSetAuthMethod(provider: OAuthProviderId, method: ProviderAuthMethod): void {
    bridgeSend({ type: "oauth/setAuthMethod", requestId: uid(), provider, method });
  }
  // Paste-code fallback (PKCE / remote-WSL). `code` is a single-use inbound code
  // or redirect URL — never a stored access/refresh token; host never logs it.
  // @see docs/specs/218-app-chat-provider-settings/spec.md [FR-1] [FR-2] [FR-4] [FR-6] [NFR-1] [NFR-2]
  function oauthSubmitCode(provider: OAuthProviderId, code: string): void {
    setOauthProgress((prev) => ({
      ...prev,
      [provider]: { requestId: uid(), provider, phase: "exchanging" },
    }));
    bridgeSend({ type: "oauth/submitCode", requestId: uid(), provider, code });
  }
  function oauthCancel(provider: OAuthProviderId): void {
    setOauthProgress((prev) => {
      if (!(provider in prev)) return prev;
      const next = { ...prev };
      delete next[provider];
      return next;
    });
    bridgeSend({ type: "oauth/cancel", requestId: uid(), provider });
  }

  // ─── Custom Models · Pi SDK track ─────────────────────────────────────────
  // @see docs/specs/214-app-chat-settings/spec.md [FR-9] [FR-10]
  // @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-CUSTOM-MODELS]

  function submitCustomProviderUpsert(submission: CustomProviderFormSubmit): Promise<void> {
    setCustomSdkBusy(true);
    setCustomSdkError(null);
    return new Promise<void>((resolve) => {
      const requestId = trackProviderMutation(`Custom provider ${submission.id} saved`);
      const off = bridgeOn("customModels/result", (msg) => {
        if (msg.requestId !== requestId) return;
        off();
        setCustomSdkBusy(false);
        if (msg.ok) {
          setCustomSdkMode({ kind: "list" });
          resolve();
        } else {
          setCustomSdkError(msg.error ?? "Failed to save custom provider");
          resolve();
        }
      });
      bridgeSend({
        type: "customModels/upsertProvider",
        requestId,
        provider: {
          id: submission.id,
          ...(submission.displayName ? { displayName: submission.displayName } : {}),
          baseUrl: submission.baseUrl,
          api: submission.api,
          apiKeyRef: submission.apiKeyRef,
          ...(submission.apiKeyValue ? { apiKeyValue: submission.apiKeyValue } : {}),
          ...(submission.authHeader !== undefined ? { authHeader: submission.authHeader } : {}),
          models: submission.models,
          ...(submission.compat && Object.keys(submission.compat).length > 0
            ? { compat: submission.compat }
            : {}),
        },
      });
    });
  }

  /**
   * Tracks which provider id is awaiting an inline "Are you sure?" confirmation.
   * `window.confirm` is unreliable in VSCode webviews (some contexts return
   * undefined, blocking the delete entirely), so the card surfaces a two-step
   * inline confirm instead — first click arms the action, second click executes.
   *
   * @see docs/specs/214-app-chat-settings/spec.md [FR-9]
   */
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const removeConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const removeCustomProvider = useCallback(
    (providerId: string): void => {
      if (removeConfirmTimerRef.current) {
        clearTimeout(removeConfirmTimerRef.current);
        removeConfirmTimerRef.current = null;
      }
      if (pendingRemoveId === providerId) {
        // Second click within the arm window — actually delete.
        setPendingRemoveId(null);
        setCustomSdkError(null);
        const requestId = trackProviderMutation(`Custom provider ${providerId} removed`);
        const off = bridgeOn("customModels/result", (msg) => {
          if (msg.requestId !== requestId) return;
          off();
          if (!msg.ok) setCustomSdkError(msg.error ?? "Failed to remove custom provider");
        });
        bridgeSend({ type: "customModels/removeProvider", requestId, providerId });
        return;
      }
      // First click — arm the confirm; auto-disarm after 4s so users can't accidentally
      // delete by double-tapping much later.
      setPendingRemoveId(providerId);
      removeConfirmTimerRef.current = setTimeout(() => setPendingRemoveId(null), 4_000);
    },
    [pendingRemoveId],
  );

  function renderCustomSdkList(): ReactElement {
    const providers: readonly CustomProviderSummary[] =
      snapshot?.customModels?.piSdk.providers ?? [];
    return (
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap justify-end gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setCustomSdkMode({ kind: "create", preset: PRESET_CUSTOM_BLANK })}
            disabled={customSdkBusy}
          >
            <Plus size={11} />
            {CONNECT.customAction}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="default"
            onClick={() => setCustomSdkMode({ kind: "preset" })}
            disabled={customSdkBusy}
          >
            <Plus size={11} />
            {MODELS.customSdkUsePresetLabel}
          </Button>
        </div>
        {providers.length === 0 ? (
          <p className="rounded-sm border bg-muted/30 px-2 py-2 text-[11px] text-muted-foreground">
            {MODELS.customSdkEmpty}
          </p>
        ) : (
          <div className="grid gap-2 @[380px]:grid-cols-2">
            {providers.map((summary) => (
              <CustomModelCard
                key={summary.id}
                summary={summary}
                onEdit={() => setCustomSdkMode({ kind: "edit", providerId: summary.id })}
                onRemove={() => removeCustomProvider(summary.id)}
                removeArmed={pendingRemoveId === summary.id}
              />
            ))}
          </div>
        )}
      </div>
    );
  }

  function renderCustomSdkEdit(providerId: string): ReactElement {
    const summary = snapshot?.customModels?.piSdk.providers.find((p) => p.id === providerId);
    if (!summary) {
      return (
        <p className="rounded-sm border bg-muted/30 px-2 py-2 text-[11px] text-muted-foreground">
          Provider not found. It may have been removed.
        </p>
      );
    }
    return (
      <CustomProviderForm
        initial={{
          id: summary.id,
          ...(summary.displayName ? { displayName: summary.displayName } : {}),
          baseUrl: summary.baseUrl,
          api: summary.api,
          apiKeySource: summary.apiKeySource,
          ...(summary.apiKeyLabel ? { apiKeyLabel: summary.apiKeyLabel } : {}),
          ...(summary.authHeader !== undefined ? { authHeader: summary.authHeader } : {}),
          ...(summary.compatFlags ? { compatFlags: summary.compatFlags } : {}),
          // Models[] is hydrated from the redacted summary — id/name/contextWindow
          // only. Cost/headers/per-model compat are not echoed via the snapshot.
          // @see docs/specs/214-app-chat-settings/spec.md [NFR-1]
          models: summary.models.map((m) => {
            const entry: {
              id: string;
              name: string;
              api?: typeof m.api;
              contextWindow?: number;
              maxTokens?: number;
              capabilities?: typeof m.capabilities;
            } = {
              id: m.id,
              name: m.name,
            };
            if (m.api) entry.api = m.api;
            if (m.contextWindow !== undefined) entry.contextWindow = m.contextWindow;
            if (m.maxTokens !== undefined) entry.maxTokens = m.maxTokens;
            if (m.capabilities) entry.capabilities = { ...m.capabilities };
            return entry;
          }),
        }}
        onSubmit={(submission) => submitCustomProviderUpsert(submission)}
        onCancel={() => setCustomSdkMode({ kind: "list" })}
      />
    );
  }
  function detectPiBinary(): void {
    bridgeSend({
      type: "external/detectPiBinary",
      requestId: trackProviderMutation("Pi CLI detection complete"),
    });
  }
  function setEphemeralSession(enabled: boolean): void {
    bridgeSend({
      type: "external/setEphemeral",
      requestId: trackProviderMutation(`Ephemeral sessions ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function setRpcEnabled(enabled: boolean): void {
    bridgeSend({
      type: "external/setRpcEnabled",
      requestId: trackProviderMutation(`Pi RPC ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function setTelemetryEnabled(enabled: boolean): void {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            telemetry: {
              ...(prev.telemetry ?? DEFAULT_TELEMETRY_SETTINGS),
              enabled,
              effectiveEnabled:
                enabled && (prev.telemetry ?? DEFAULT_TELEMETRY_SETTINGS).vscodeTelemetryEnabled,
            },
          }
        : prev,
    );
    bridgeSend({
      type: "telemetry/setEnabled",
      requestId: trackTelemetryMutation(`Anonymous analytics ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function setExperimentalBlueprintEnabled(enabled: boolean): void {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            experimental: {
              ...(prev.experimental ?? DEFAULT_EXPERIMENTAL_SETTINGS),
              blueprintEnabled: enabled,
            },
          }
        : prev,
    );
    bridgeSend({
      type: "experimental/setBlueprintEnabled",
      requestId: trackExperimentalMutation(`Blueprint ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function setExperimentalCanvasEnabled(enabled: boolean): void {
    setSnapshot((prev) =>
      prev
        ? {
            ...prev,
            experimental: {
              ...(prev.experimental ?? DEFAULT_EXPERIMENTAL_SETTINGS),
              canvasEnabled: enabled,
            },
          }
        : prev,
    );
    bridgeSend({
      type: "experimental/setCanvasEnabled",
      requestId: trackExperimentalMutation(`Canvas ${enabled ? "enabled" : "disabled"}`),
      enabled,
    });
  }
  function setWorkbenchViewVisible(viewId: WorkbenchViewId, visible: boolean): void {
    const previous = experimentalSettings.workbenchHiddenViews;
    const hidden = visible
      ? previous.filter((id) => id !== viewId)
      : WORKBENCH_VISIBILITY_VIEW_IDS.filter((id) => id === viewId || previous.includes(id));
    const requestId = trackExperimentalMutation(
      `${WORKBENCH_VIEW_LABELS[viewId]} ${visible ? "shown" : "hidden"}`,
    );
    pendingVisibilityRollbacks.current.set(requestId, previous);
    setSnapshot((current) =>
      current
        ? {
            ...current,
            experimental: {
              ...(current.experimental ?? DEFAULT_EXPERIMENTAL_SETTINGS),
              workbenchHiddenViews: hidden,
            },
          }
        : current,
    );
    bridgeSend({
      type: "experimental/setWorkbenchHiddenViews",
      requestId,
      hidden,
    });
  }
  function showAllWorkbenchViews(): void {
    const previous = experimentalSettings.workbenchHiddenViews;
    if (previous.length === 0) return;
    const hidden = previous.filter((id) => !HIDEABLE_WORKBENCH_VIEW_IDS.includes(id));
    const requestId = trackExperimentalMutation("All Workbench views shown");
    pendingVisibilityRollbacks.current.set(requestId, previous);
    setSnapshot((current) =>
      current
        ? {
            ...current,
            experimental: {
              ...(current.experimental ?? DEFAULT_EXPERIMENTAL_SETTINGS),
              workbenchHiddenViews: hidden,
            },
          }
        : current,
    );
    bridgeSend({ type: "experimental/setWorkbenchHiddenViews", requestId, hidden });
  }
  function openOutputLogs(): void {
    bridgeSend({ type: "chat/showLogs", requestId: uid() });
  }
  function openModelsJson(): void {
    bridgeSend({ type: "chat/openModelsJson", requestId: uid() });
  }

  const fileCtxOn = contextSettings.includeActiveFileContext;
  const sdkReady = sdkEnabled && providerStats.ready > 0;
  const rpcConnected = rpcStatus === "connected";

  return (
    <TooltipProvider>
      <div className="afx-surface-subtle @container h-full overflow-y-auto overflow-x-hidden [scrollbar-width:thin] [scrollbar-color:var(--border)_transparent]">
        <div className="flex min-w-0 flex-col gap-3 px-2 py-3">
          {/* Surface: [ChatSettings.Header] — sticky header strip */}
          <div className="sticky top-0 z-20 -mx-2 -mt-3 border-b bg-background/95 px-2 py-3 backdrop-blur">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">
                  <span className="afx-surface-card flex h-7 w-7 shrink-0 items-center justify-center rounded-md border text-afx-brand-soft">
                    <Settings2 size={15} />
                  </span>
                  {HEADER.title}
                </h2>
                <p className="mt-1 text-[11px] text-muted-foreground">{HEADER.subtitle}</p>
              </div>
            </div>

            {/* Instance status strip */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-sm border bg-muted/20 px-2 py-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill
                  on={sdkReady}
                  label={HEADER.sdkPillLabel}
                  tooltip={sdkReady ? HEADER.sdkPillOnTooltip : HEADER.sdkPillOffTooltip}
                  onClick={() => jumpToSection("runtimes")}
                />
                {rpcEnabled && (
                  <StatusPill
                    on={rpcConnected}
                    label={HEADER.rpcPillLabel}
                    tooltip={rpcConnected ? HEADER.rpcPillOnTooltip : HEADER.rpcPillOffTooltip}
                    onClick={() => jumpToSection("runtimes")}
                  />
                )}
                {!sdkReady && !rpcEnabled && (
                  <StatusPill
                    on={false}
                    label={HEADER.notConfiguredLabel}
                    tooltip={HEADER.notConfiguredTooltip}
                  />
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  title={HEADER.restartActiveTooltip}
                  disabled={!recoveryActions?.onRestartAgent}
                  onClick={recoveryActions?.onRestartAgent}
                  aria-label={HEADER.restartActiveTooltip}
                >
                  <Zap size={11} />
                  <span className="truncate">{HEADER.restartActiveLabel}</span>
                </Button>
                <button
                  type="button"
                  title={fileCtxOn ? HEADER.fileCtxOnTooltip : HEADER.fileCtxOffTooltip}
                  aria-label={fileCtxOn ? HEADER.fileCtxOnTooltip : HEADER.fileCtxOffTooltip}
                  aria-pressed={fileCtxOn}
                  onClick={() => applyIncludeActiveFileContext(!fileCtxOn)}
                  className={cn(
                    "flex items-center gap-1 rounded-sm border px-1.5 py-1 text-[10px] transition-colors",
                    fileCtxOn
                      ? "border-afx-brand/40 bg-afx-brand/10 text-afx-brand"
                      : "border-border/70 bg-card/35 text-muted-foreground hover:bg-muted/50",
                  )}
                >
                  <FileText size={11} />
                  <span>{HEADER.fileCtxLabel}</span>
                  {fileCtxOn && <span className="text-afx-brand">✓</span>}
                </button>
              </div>
            </div>

            {/* 6-group nav */}
            <div className="grid grid-cols-6 gap-1">
              {SETTINGS_SECTIONS.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  aria-label={section.label}
                  className={cn(
                    "h-6 min-w-0 shrink-0 rounded-sm border border-transparent px-1 font-mono text-[9px] uppercase tracking-[0.06em] text-muted-foreground transition-colors hover:border-border hover:bg-muted hover:text-foreground",
                    activeSection === section.id &&
                      "border-border bg-muted text-foreground shadow-sm ring-1 ring-foreground/10",
                  )}
                  onClick={() => jumpToSection(section.id)}
                >
                  <span aria-hidden="true" className="hidden @[250px]:inline">
                    {section.label}
                  </span>
                  <span aria-hidden="true" className="@[250px]:hidden">
                    {section.shortLabel}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Surface: [ChatSettings.Readiness] */}
          {isCheckingAgent ? <SettingsSetupCard /> : null}
          {!isCheckingAgent ? (
            <SettingsConnectPanel
              runtimeUnconfigured={runtimeUnconfigured}
              hasUsableRuntime={hasUsableRuntime}
              hostedKeyCount={configuredHostedCount}
              customProviderCount={customProviderCount}
              rpcConnected={rpcConnected}
              rpcEnabled={rpcEnabled}
              recoveryActions={recoveryActions}
              providers={providers}
              onHostedKey={() => openHostedKeySetup()}
              onHostedProvider={openHostedKeySetup}
              onCustomEndpoint={openCustomEndpointSetup}
              onRuntimes={openRuntimesSetup}
            />
          ) : null}
          {runtimeUnavailable ? (
            <AgentRecoveryCard status={agentStatus} actions={recoveryActions} />
          ) : null}

          {/* ────────────────────────────────────────────────────────────────── */}
          {/* Surface: [ChatSettings.Workspace]                                 */}
          {/* ────────────────────────────────────────────────────────────────── */}
          <SettingsCard
            id="workspace"
            icon={SlidersHorizontal}
            title={WORKSPACE.groupTitle}
            description={WORKSPACE.groupDescription}
          >
            {/* Mode */}
            <div className="flex flex-col gap-1.5">
              <div>
                <p className="text-[11px] font-semibold text-foreground">{WORKSPACE.modeLabel}</p>
                <p className="text-[10px] text-muted-foreground">{WORKSPACE.modeDescription}</p>
              </div>
              <RadioGroup
                value={activeMode}
                onValueChange={(value) => applyMode(value as WorkspaceMode)}
                className="grid gap-2"
              >
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2 rounded-sm border bg-muted/20 px-2 py-2 transition-colors hover:bg-muted/40",
                    activeMode === "code" && "border-border bg-muted/40",
                  )}
                  onClick={(event) => {
                    if (
                      (event.target as HTMLElement | null)?.closest(
                        '[data-slot="radio-group-item"]',
                      )
                    ) {
                      return;
                    }
                    applyMode("code");
                  }}
                >
                  <RadioGroupItem value="code" className="mt-0.5" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-foreground">
                        {WORKSPACE.codeName}
                      </span>
                      <InfoTooltip content={WORKSPACE.codeTooltip} />
                    </div>
                    <span className="text-[10px] leading-relaxed text-muted-foreground">
                      {WORKSPACE.codeDescription}
                    </span>
                  </div>
                </label>
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2 rounded-sm border bg-muted/20 px-2 py-2 transition-colors hover:bg-muted/40",
                    activeMode === "explore" && "border-amber-500/40 bg-amber-500/5",
                  )}
                  onClick={(event) => {
                    if (
                      (event.target as HTMLElement | null)?.closest(
                        '[data-slot="radio-group-item"]',
                      )
                    ) {
                      return;
                    }
                    applyMode("explore");
                  }}
                >
                  <RadioGroupItem value="explore" className="mt-0.5" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-foreground">
                        {WORKSPACE.exploreName}
                      </span>
                      <Badge
                        variant="outline"
                        className="h-4 px-1 text-[9px] uppercase tracking-wide"
                      >
                        Experimental
                      </Badge>
                      <InfoTooltip content={WORKSPACE.exploreTooltip} />
                    </div>
                    <span className="text-[10px] leading-relaxed text-muted-foreground">
                      {WORKSPACE.exploreDescription}
                    </span>
                  </div>
                </label>
                <label
                  className={cn(
                    "flex cursor-pointer items-start gap-2 rounded-sm border bg-muted/20 px-2 py-2 transition-colors hover:bg-muted/40",
                    activeMode === "spec" && "border-violet-500/40 bg-violet-500/5",
                  )}
                  onClick={(event) => {
                    if (
                      (event.target as HTMLElement | null)?.closest(
                        '[data-slot="radio-group-item"]',
                      )
                    ) {
                      return;
                    }
                    applyMode("spec");
                  }}
                >
                  <RadioGroupItem value="spec" className="mt-0.5" />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-foreground">
                        {WORKSPACE.specName}
                      </span>
                      <Badge
                        variant="outline"
                        className="h-4 px-1 text-[9px] uppercase tracking-wide"
                      >
                        New
                      </Badge>
                      <InfoTooltip content={WORKSPACE.specTooltip} />
                    </div>
                    <span className="text-[10px] leading-relaxed text-muted-foreground">
                      {WORKSPACE.specDescription}
                    </span>
                  </div>
                </label>
              </RadioGroup>
            </div>

            {/* Composer Intent — shared slots with parent-tuned slot 4 */}
            <div className="flex flex-col gap-1.5 border-t border-border/50 pt-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-[11px] font-semibold text-foreground">
                    {WORKSPACE.intentLabel}
                  </p>
                  <InfoTooltip content={WORKSPACE.intentTooltip} />
                </div>
                <p className="text-[10px] text-muted-foreground">{WORKSPACE.intentDescription}</p>
              </div>
              <RadioGroup
                value={String(activeIntentSlot)}
                onValueChange={(value) => applyIntentSlot(normalizeIntentSlot(Number(value)))}
                className="grid grid-cols-2 gap-2"
              >
                {([1, 2, 3, 4] as const).map((slot) => {
                  const entry = getIntentPrompt(activeIntentParent, slot);
                  return (
                    <label
                      key={slot}
                      className={cn(
                        "flex cursor-pointer items-start gap-2 rounded-sm border bg-muted/20 px-2 py-2 transition-colors hover:bg-muted/40",
                        activeIntentSlot === slot && "border-border bg-muted/40",
                      )}
                    >
                      <RadioGroupItem value={String(slot)} className="mt-0.5" />
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
                          {entry.label}
                          {entry.estimatedTokens > 0 ? (
                            <span
                              className="rounded-full border border-border/70 px-1.5 py-0.5 text-[9px] leading-none text-muted-foreground"
                              title={formatIntentPromptTitle(entry.estimatedTokens)}
                            >
                              {formatIntentPromptBadge(entry.estimatedTokens)}
                            </span>
                          ) : null}
                        </span>
                        <span className="text-[10px] leading-relaxed text-muted-foreground">
                          {entry.description}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </RadioGroup>
              <SwitchRow
                id="intent-minimized"
                label={WORKSPACE.intentMinimizedLabel}
                description={WORKSPACE.intentMinimizedDescription}
                tooltip={WORKSPACE.intentMinimizedTooltip}
                checked={intentMinimized}
                onCheckedChange={applyIntentMinimized}
              />
              <div className="rounded-sm border border-border/60 bg-muted/10 px-2 py-2">
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-medium text-foreground">
                      {intentScopeText}
                    </p>
                    <p className="truncate text-[10px] text-muted-foreground">
                      Effective: {getIntentPrompt(activeIntentParent, activeIntentSlot).label} ·{" "}
                      {intentMinimized ? "minimized" : "expanded"}
                    </p>
                  </div>
                </div>
                <RadioGroup
                  value={intentScope}
                  onValueChange={(value) => applyIntentScope(value as "global" | "workspace")}
                  className="mt-2 grid gap-1.5 @[420px]:grid-cols-2"
                >
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-sm border bg-background/40 px-2 py-1.5 transition-colors hover:bg-muted/40",
                      intentScope === "global" && "border-border bg-muted/40",
                    )}
                    onClick={(event) => {
                      if (
                        (event.target as HTMLElement | null)?.closest(
                          '[data-slot="radio-group-item"]',
                        )
                      ) {
                        return;
                      }
                      applyIntentScope("global");
                    }}
                  >
                    <RadioGroupItem value="global" className="mt-0.5" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-[10px] font-medium text-foreground">
                        Global default
                      </span>
                      <span className="text-[9px] leading-relaxed text-muted-foreground">
                        Use across workspaces.
                      </span>
                    </span>
                  </label>
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-sm border bg-background/40 px-2 py-1.5 transition-colors hover:bg-muted/40",
                      intentScope === "workspace" && "border-border bg-muted/40",
                    )}
                    onClick={(event) => {
                      if (
                        (event.target as HTMLElement | null)?.closest(
                          '[data-slot="radio-group-item"]',
                        )
                      ) {
                        return;
                      }
                      applyIntentScope("workspace");
                    }}
                  >
                    <RadioGroupItem value="workspace" className="mt-0.5" />
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="text-[10px] font-medium text-foreground">
                        This workspace
                      </span>
                      <span className="text-[9px] leading-relaxed text-muted-foreground">
                        Override just here.
                      </span>
                    </span>
                  </label>
                </RadioGroup>
              </div>
            </div>

            {/* Active-file context — workspace default, mirrored in header chip */}
            <SwitchRow
              id="active-file-context"
              label={WORKSPACE.fileCtxLabel}
              description={WORKSPACE.fileCtxDescription}
              tooltip={WORKSPACE.fileCtxTooltip}
              checked={fileCtxOn}
              onCheckedChange={applyIncludeActiveFileContext}
            />
          </SettingsCard>

          {/* ────────────────────────────────────────────────────────────────── */}
          {/* Surface: [ChatSettings.Runtimes]                                  */}
          {/* ────────────────────────────────────────────────────────────────── */}
          <SettingsCard
            id="runtimes"
            icon={PlugZap}
            title={RUNTIMES.groupTitle}
            description={RUNTIMES.groupDescription}
          >
            <div className="flex flex-col gap-2">
              {/* SDK instance card — always rendered */}
              <InstanceCard
                title={RUNTIMES.sdkCardTitle}
                description={RUNTIMES.sdkCardDescription}
                tooltip={RUNTIMES.sdkCardTooltip}
                status={sdkReady ? "ready" : "off"}
                statusLabel={
                  sdkReady
                    ? `${providerStats.ready} key${providerStats.ready === 1 ? "" : "s"} · ${providerStats.models} models`
                    : providerStats.total > 0
                      ? "Keys needed"
                      : "No keys configured"
                }
              >
                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    title={RUNTIMES.sdkRestartTooltip}
                    disabled={!recoveryActions?.onRestartAgent}
                    onClick={recoveryActions?.onRestartAgent}
                  >
                    <Zap size={11} />
                    Restart
                  </Button>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  {RUNTIMES.sdkManageNote}{" "}
                  <button
                    type="button"
                    className="text-afx-brand hover:underline"
                    onClick={() => jumpToSection("models")}
                  >
                    Models tab →
                  </button>
                </p>
                <TroubleshootDisclosure actions={recoveryActions} />
              </InstanceCard>

              {/* RPC instance card — always rendered so toggle is discoverable */}
              <InstanceCard
                title={RUNTIMES.rpcCardTitle}
                description={RUNTIMES.rpcCardDescription}
                tooltip=""
                status={
                  rpcEnabled
                    ? rpcStatus === "connected"
                      ? "ready"
                      : rpcStatus === "unavailable"
                        ? "warn"
                        : "off"
                    : "off"
                }
                statusLabel={
                  rpcEnabled
                    ? rpcStatus === "connected"
                      ? `Connected · ${piAgent?.modelCount ?? 0} models`
                      : "Enabled · not connected"
                    : "Off"
                }
              >
                <SwitchRow
                  id="rpc-enable"
                  label={RUNTIMES.rpcEnableLabel}
                  description={RUNTIMES.rpcEnableDescription}
                  tooltip={RUNTIMES.rpcEnableTooltip}
                  checked={rpcEnabled}
                  onCheckedChange={setRpcEnabled}
                />
                {rpcEnabled && (
                  <>
                    <p className="rounded-sm border border-border/60 bg-muted/10 px-2 py-1.5 text-[10px] leading-relaxed text-muted-foreground">
                      {RUNTIMES.rpcLoginGuidance}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        title={RUNTIMES.rpcRestartTooltip}
                        disabled={!recoveryActions?.onRestartAgent}
                        onClick={recoveryActions?.onRestartAgent}
                      >
                        <Zap size={11} />
                        Restart
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        title={RUNTIMES.rpcReconnectTooltip}
                        disabled={!recoveryActions?.onRetryConnection}
                        onClick={recoveryActions?.onRetryConnection}
                      >
                        <RefreshCw size={11} />
                        Reconnect
                      </Button>
                    </div>

                    {/* Session controls */}
                    <SwitchRow
                      id="ephemeral-session"
                      label={RUNTIMES.rpcEphemeralLabel}
                      description={RUNTIMES.rpcEphemeralDescription}
                      tooltip={RUNTIMES.rpcEphemeralTooltip}
                      checked={snapshot?.engine.ephemeral ?? false}
                      onCheckedChange={setEphemeralSession}
                    />
                    {/* Advanced paths */}
                    <details className="group rounded-md border bg-card/25 px-2.5 py-2">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] font-semibold text-foreground marker:hidden">
                        <span>Advanced paths</span>
                        <ChevronDown
                          size={13}
                          className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                        />
                      </summary>
                      <div className="mt-2 flex flex-col gap-2">
                        <div className="flex items-end gap-1.5">
                          <div className="min-w-0 flex-1">
                            <ConfigField
                              label="Pi binary path"
                              value={snapshot?.engine.agentBinary ?? "pi"}
                              settingKey="afx.agentBinaryPath"
                              hint="Command or absolute path used to spawn Pi when RPC is enabled."
                            />
                          </div>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="mb-[1px] shrink-0"
                            onClick={detectPiBinary}
                          >
                            Detect
                          </Button>
                        </div>
                        <ConfigField
                          label="Session directory"
                          value={snapshot?.sdk?.sessionDir || "extension-managed storage"}
                          settingKey="afx.sessionDir"
                          hint="Where Pi writes session JSONL. Default: ~/.pi/sessions/"
                        />
                        <ConfigField
                          label="Bundled Pi npm"
                          value={snapshot?.about.bundledPiNpmVersion ?? "?"}
                          hint="Pi version compiled into AFX. Read-only — update AFX to change."
                        />
                      </div>
                    </details>

                    <TroubleshootDisclosure actions={recoveryActions} />
                  </>
                )}
              </InstanceCard>
            </div>

            {/* Behaviour card — scoped to active instance */}
            <div className="mt-2 flex flex-col gap-2 rounded-md border bg-muted/10 px-2.5 py-2.5">
              <div className="flex items-start gap-2">
                <Cpu size={13} className="mt-0.5 shrink-0 text-afx-brand-soft" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[11px] font-semibold text-foreground">
                      {RUNTIMES.behaviourCardTitle}
                    </p>
                    <InfoTooltip content={RUNTIMES.behaviourCardTooltip} />
                  </div>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    {RUNTIMES.behaviourCardDescription}
                  </p>
                </div>
              </div>
              <div className="rounded-sm border border-afx-brand-soft/20 bg-afx-brand-soft/5 px-2 py-1.5 text-[10px] text-muted-foreground">
                <span className="font-semibold text-foreground">
                  {RUNTIMES.behaviourScopePrefix}
                </span>{" "}
                {rpcEnabled && rpcConnected
                  ? `${RUNTIMES.rpcCardTitle} · ${piAgent?.name ?? "Pi RPC"}`
                  : sdkEnabled
                    ? `${RUNTIMES.sdkCardTitle}`
                    : "Not configured"}
                <p className="mt-0.5">{RUNTIMES.behaviourScopeNote}</p>
              </div>

              <div className="flex flex-col gap-3">
                <SelectRow
                  id="thinking-level"
                  labelIcon={<Brain size={11} className="text-afx-brand-soft" />}
                  label={RUNTIMES.thinkingLabel}
                  sublabel={RUNTIMES.thinkingSublabel}
                  description={RUNTIMES.thinkingDescription}
                  tooltip={RUNTIMES.thinkingTooltip}
                  value={runtime.thinkingLevel ?? ""}
                  onChange={(v) => applyThinkingLevel(v as ThinkingLevel)}
                  disabled={runtimeControlsDisabled}
                  placeholderShown={!runtime.thinkingLevel}
                  options={thinkingLevelOptions(runtime.availableThinkingLevels)}
                />
                <SelectRow
                  id="steering-mode"
                  label={RUNTIMES.steeringLabel}
                  sublabel={RUNTIMES.steeringSublabel}
                  description={RUNTIMES.steeringDescription}
                  tooltip={RUNTIMES.steeringTooltip}
                  value={runtime.steeringMode ?? ""}
                  onChange={(v) => applySteeringMode(v as QueueMode)}
                  disabled={runtimeControlsDisabled}
                  placeholderShown={!runtime.steeringMode}
                  options={QUEUE_MODES}
                />
                <SelectRow
                  id="followup-mode"
                  label={RUNTIMES.followUpLabel}
                  sublabel={RUNTIMES.followUpSublabel}
                  description={RUNTIMES.followUpDescription}
                  tooltip={RUNTIMES.followUpTooltip}
                  value={runtime.followUpMode ?? ""}
                  onChange={(v) => applyFollowUpMode(v as QueueMode)}
                  disabled={runtimeControlsDisabled}
                  placeholderShown={!runtime.followUpMode}
                  options={QUEUE_MODES}
                />
                <SwitchRow
                  id="auto-compaction"
                  label={RUNTIMES.compactionLabel}
                  sublabel={RUNTIMES.compactionSublabel}
                  description={RUNTIMES.compactionDescription}
                  tooltip={RUNTIMES.compactionTooltip}
                  checked={runtime.autoCompactionEnabled ?? false}
                  onCheckedChange={applyAutoCompaction}
                  disabled={runtimeControlsDisabled}
                />
                <SwitchRow
                  id="auto-retry"
                  label={RUNTIMES.retryLabel}
                  sublabel={RUNTIMES.retrySublabel}
                  description={RUNTIMES.retryDescription}
                  tooltip={RUNTIMES.retryTooltip}
                  checked={runtime.autoRetryEnabled ?? false}
                  onCheckedChange={applyAutoRetry}
                  disabled={runtimeControlsDisabled}
                />
                <UsageWarningRows />
                <ConfigField
                  label={RUNTIMES.responseTimeoutLabel}
                  value={`${Math.round((snapshot?.engine.responseStartTimeoutMs ?? 60_000) / 1_000)}s`}
                  settingKey="afx.runtime.responseStartTimeoutMs"
                  actionLabel="Configure"
                  hint={RUNTIMES.responseTimeoutDescription}
                />
              </div>
            </div>
          </SettingsCard>

          {/* ────────────────────────────────────────────────────────────────── */}
          {/* Surface: [ChatSettings.Models]                                     */}
          {/* ────────────────────────────────────────────────────────────────── */}
          <SettingsCard
            id="models"
            icon={KeyRound}
            title={MODELS.groupTitle}
            description={MODELS.groupDescription}
          >
            <Tabs
              value={modelsSubTab}
              onValueChange={(v) => setModelsSubTab(v as "builtin" | "custom")}
            >
              <TabsList className="w-full">
                <TabsTrigger value="builtin">
                  <KeyRound />
                  <span className="truncate">{MODELS.builtinTabLabel}</span>
                </TabsTrigger>
                <TabsTrigger value="custom">
                  <Server />
                  <span className="truncate">{MODELS.customTabLabel}</span>
                </TabsTrigger>
              </TabsList>

              {/* Surface: [ChatSettings.Models.Builtin] */}
              <TabsContent value="builtin" className="flex flex-col gap-2">
                <div className="rounded-md border border-afx-brand-soft/20 bg-afx-brand-soft/5 px-2.5 py-2">
                  <p className="text-[11px] font-semibold text-foreground">{CONNECT.hostedTitle}</p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    {CONNECT.hostedDescription}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                      <Sparkles size={10} />
                      {MODELS.subscriptionGroupTitle}
                    </span>
                    {QUICK_SUBSCRIPTION_PROVIDER_IDS.map((id) => {
                      const provider = providers.find((entry) => entry.id === id);
                      if (!provider) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          className="rounded-sm border border-border/70 bg-card/35 px-1.5 py-0.5 text-[10px] text-foreground transition-colors hover:border-afx-brand/40 hover:bg-afx-brand/10"
                          onClick={() => openHostedKeySetup(id)}
                        >
                          {provider.displayName ?? providerLabel(provider.id)}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                      {MODELS.apiKeyGroupTitle}
                    </span>
                    {QUICK_HOSTED_PROVIDER_IDS.map((id) => {
                      const provider = providers.find((entry) => entry.id === id);
                      if (!provider) return null;
                      return (
                        <button
                          key={id}
                          type="button"
                          className="rounded-sm border border-border/70 bg-card/35 px-1.5 py-0.5 text-[10px] text-foreground transition-colors hover:border-afx-brand/40 hover:bg-afx-brand/10"
                          onClick={() => openHostedKeySetup(id)}
                        >
                          {provider.displayName ?? providerLabel(provider.id)}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="rounded-md border bg-muted/20 p-2">
                  <div className="grid grid-cols-3 gap-1">
                    <ProviderStat label="Providers" value={providerStats.total} />
                    <ProviderStat label="Ready" value={providerStats.ready} />
                    <ProviderStat label="Models" value={providerStats.models} />
                  </div>
                  <Input
                    value={providerSearch}
                    onChange={(event) => setProviderSearch(event.currentTarget.value)}
                    placeholder={MODELS.searchPlaceholder}
                    aria-label={MODELS.searchLabel}
                    className="mt-2 h-8 text-xs"
                  />
                  <div className="mt-2 flex flex-wrap gap-1">
                    {PROVIDER_FILTERS.map((filter) => (
                      <ProviderFilterButton
                        key={filter.value}
                        label={filter.label}
                        count={
                          filter.value === "ready"
                            ? providerStats.ready
                            : filter.value === "needs-key"
                              ? providerStats.needsKey
                              : providerStats.total
                        }
                        active={providerFilter === filter.value}
                        onClick={() => setProviderFilter(filter.value)}
                      />
                    ))}
                  </div>
                </div>
                {/* Provider tile grid — grouped by auth family, single-active accordion */}
                <div className="flex flex-col gap-3">
                  {visibleProviderGroups.map((group) => (
                    <section key={group.id} className="flex flex-col gap-1.5">
                      <div className="flex min-w-0 items-center gap-1.5 px-0.5">
                        <group.icon size={12} className="shrink-0 text-afx-brand-soft" />
                        <h4 className="font-mono text-[10px] uppercase tracking-[0.1em] text-foreground">
                          {group.title}
                        </h4>
                        <span className="min-w-0 truncate text-[10px] text-muted-foreground">
                          {group.description}
                        </span>
                      </div>
                      <div className="grid gap-2 @[380px]:grid-cols-2">
                        {group.providers.map((provider) => (
                          <ProviderCard
                            key={provider.id}
                            provider={provider.id}
                            displayName={provider.displayName ?? providerLabel(provider.id)}
                            modelHint={provider.modelHint ?? "Models available from this provider"}
                            state={provider.state}
                            configuredModelCount={provider.modelCount}
                            defaultModel={provider.defaultModel}
                            modelOptions={provider.models}
                            helpUrl={provider.helpUrl}
                            configFields={provider.configFields}
                            configuredConfigFields={provider.configuredConfigFields}
                            compact={expandedProvider !== provider.id}
                            focusKeyInput={focusProviderKey === provider.id}
                            oauthCapable={provider.oauthCapable}
                            oauthFlow={provider.oauthFlow}
                            dualMethod={provider.dualMethod}
                            activeMethod={
                              oauthStatus[provider.id]?.activeMethod ?? provider.activeMethod
                            }
                            subscriptionConnected={
                              oauthStatus[provider.id]?.connected ?? provider.subscriptionConnected
                            }
                            oauthPhase={oauthProgress[provider.id]?.phase}
                            oauthUserCode={oauthProgress[provider.id]?.userCode}
                            oauthVerificationUri={oauthProgress[provider.id]?.verificationUri}
                            oauthMessage={
                              oauthProgress[provider.id]?.message ?? oauthError[provider.id]
                            }
                            onExpand={() =>
                              setExpandedProvider(
                                expandedProvider === provider.id ? null : provider.id,
                              )
                            }
                            onSaveKey={(key, config) => saveProviderKey(provider.id, key, config)}
                            onClearKey={() => clearProviderKey(provider.id)}
                            onChangeDefault={(modelId) =>
                              setProviderDefaultModel(provider.id, modelId)
                            }
                            onOAuthSignIn={(enterpriseDomain) =>
                              oauthSignIn(provider.id, enterpriseDomain)
                            }
                            onOAuthSignOut={() => oauthSignOut(provider.id)}
                            onOAuthSetMethod={(method) => oauthSetAuthMethod(provider.id, method)}
                            onOAuthSubmitCode={(code) => oauthSubmitCode(provider.id, code)}
                            onOAuthCancel={() => oauthCancel(provider.id)}
                          />
                        ))}
                      </div>
                    </section>
                  ))}
                  {providers.length === 0 ? (
                    <p className="col-span-2 rounded-sm border bg-muted/30 px-2 py-2 text-[11px] text-muted-foreground">
                      Add a provider key to enable hosted models without installing a local agent.
                    </p>
                  ) : null}
                  {providers.length > 0 && visibleProviders.length === 0 ? (
                    <p className="col-span-2 rounded-sm border bg-muted/30 px-2 py-2 text-[11px] text-muted-foreground">
                      No providers match this search/filter.
                    </p>
                  ) : null}
                </div>
                <ConfigField
                  label="Ollama base URL"
                  value={snapshot?.sdk?.ollamaBaseUrl || "not configured"}
                  settingKey="afx.sdk.ollamaBaseUrl"
                  hint="Used only by the API Provider SDK path; Pi RPC reads its own local Pi configuration."
                />
              </TabsContent>

              {/* Surface: [ChatSettings.Models.Custom] */}
              <TabsContent value="custom" className="flex flex-col gap-2">
                <div className="rounded-md border bg-muted/20 px-2.5 py-2">
                  <p className="text-[11px] font-semibold text-foreground">{MODELS.customTitle}</p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    {MODELS.customDescription}
                  </p>
                </div>
                {/* Track selector */}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted-foreground">Track:</span>
                  <div className="flex gap-1">
                    {(["sdk", "rpc"] as const).map((track) => (
                      <button
                        key={track}
                        type="button"
                        aria-pressed={customModelsTrack === track}
                        onClick={() => setCustomModelsTrack(track)}
                        className={cn(
                          "rounded-sm border px-2 py-1 text-[10px] transition-colors",
                          customModelsTrack === track
                            ? "border-afx-brand/40 bg-afx-brand/10 text-afx-brand"
                            : "border-border/70 bg-card/35 text-muted-foreground hover:bg-muted/50 hover:text-foreground",
                        )}
                      >
                        {track === "sdk" ? MODELS.customSdkTrackLabel : MODELS.customRpcTrackLabel}
                      </button>
                    ))}
                  </div>
                  <InfoTooltip content={MODELS.customTrackTooltip} />
                </div>

                {customModelsTrack === "sdk" && (
                  <div className="flex flex-col gap-2">
                    <div className="rounded-md border bg-muted/20 px-2.5 py-2">
                      <p className="text-[11px] font-semibold text-foreground">
                        {MODELS.customSdkTitle}
                      </p>
                      <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                        {MODELS.customSdkDescription}
                      </p>
                    </div>

                    {customSdkMode.kind === "list" && renderCustomSdkList()}
                    {customSdkMode.kind === "preset" && (
                      <PresetPicker
                        onSelect={(preset) => setCustomSdkMode({ kind: "create", preset })}
                        onCancel={() => setCustomSdkMode({ kind: "list" })}
                      />
                    )}
                    {customSdkMode.kind === "create" && (
                      <CustomProviderForm
                        preset={customSdkMode.preset}
                        onSubmit={(submission) => submitCustomProviderUpsert(submission)}
                        onCancel={() => setCustomSdkMode({ kind: "list" })}
                      />
                    )}
                    {customSdkMode.kind === "edit" && renderCustomSdkEdit(customSdkMode.providerId)}

                    {customSdkError ? (
                      <p
                        role="alert"
                        className="rounded-sm border border-destructive/40 bg-destructive/5 px-2 py-1 text-[10px] text-destructive"
                      >
                        {customSdkError}
                      </p>
                    ) : null}
                  </div>
                )}

                {customModelsTrack === "rpc" && (
                  <div className="rounded-md border bg-muted/20 px-2.5 py-2.5">
                    <p className="text-[11px] font-semibold text-foreground">
                      {MODELS.customRpcTitle}
                    </p>
                    <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
                      {MODELS.customRpcDescription}
                    </p>
                    {!rpcEnabled && (
                      <p className="mt-1 rounded-sm border border-amber-500/30 bg-amber-500/5 px-2 py-1.5 text-[10px] text-amber-600">
                        {MODELS.customRpcRpcOff}
                      </p>
                    )}
                    <div className="mt-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        title={MODELS.customRpcOpenTooltip}
                        onClick={openModelsJson}
                      >
                        <ExternalLink size={11} />
                        {MODELS.customRpcOpenLabel}
                      </Button>
                    </div>
                  </div>
                )}
              </TabsContent>
            </Tabs>
          </SettingsCard>

          {/* ────────────────────────────────────────────────────────────────── */}
          {/* Surface: [ChatSettings.Look]                                       */}
          {/* ────────────────────────────────────────────────────────────────── */}
          <SettingsCard
            id="look"
            icon={SwatchBook}
            title={LOOK.groupTitle}
            description={LOOK.groupDescription}
          >
            <SelectRow
              id="appearance-theme"
              labelIcon={<SwatchBook size={11} className="text-afx-brand-soft" />}
              label={LOOK.themeLabel}
              description={LOOK.themeDescription}
              tooltip={LOOK.themeTooltip}
              value={snapshot?.appearance.theme ?? "meridian"}
              onChange={(value) => applyTheme(value as AfxThemeId)}
              disabled={!snapshot?.appearance}
              options={
                snapshot?.appearance.themes.map((theme) => ({
                  value: theme.id,
                  label: `${theme.label}${theme.implemented ? "" : " — unavailable"}`,
                })) ?? [{ value: "meridian", label: "AFX / Meridian" }]
              }
            />
            <SelectRow
              id="appearance-style"
              labelIcon={<Brush size={11} className="text-afx-brand-soft" />}
              label={LOOK.styleLabel}
              description={LOOK.styleDescription}
              tooltip={LOOK.styleTooltip}
              value={snapshot?.appearance.style ?? "lyra"}
              onChange={(value) => applyStyle(value as AfxStyleId)}
              disabled={!snapshot?.appearance}
              options={
                snapshot?.appearance.styles.map((style) => ({
                  value: style.id,
                  label: `${style.label}${style.implemented ? "" : " — unavailable"}`,
                })) ?? [{ value: "lyra", label: "Lyra" }]
              }
            />
            <p className="rounded-sm border bg-muted/30 px-2 py-2 text-[11px] leading-relaxed text-muted-foreground">
              {LOOK.settingNote}
            </p>
            <div className="flex gap-2">
              <ConfigField label="Theme setting" value="afx.theme" settingKey="afx.theme" />
              <ConfigField label="Style setting" value="afx.style" settingKey="afx.style" />
            </div>
          </SettingsCard>

          {/* ────────────────────────────────────────────────────────────────── */}
          {/* Surface: [ChatSettings.Experimental]                              */}
          {/* ────────────────────────────────────────────────────────────────── */}
          <SettingsCard
            id="experimental"
            icon={Sparkles}
            title={EXPERIMENTAL.groupTitle}
            description={EXPERIMENTAL.groupDescription}
          >
            <SwitchRow
              id="experimental-blueprint"
              label={EXPERIMENTAL.blueprintLabel}
              description={EXPERIMENTAL.blueprintDescription}
              tooltip={EXPERIMENTAL.blueprintTooltip}
              checked={experimentalSettings.blueprintEnabled ?? false}
              onCheckedChange={setExperimentalBlueprintEnabled}
              disabled={!snapshot}
            />
            <SwitchRow
              id="experimental-canvas"
              label={EXPERIMENTAL.canvasLabel}
              description={EXPERIMENTAL.canvasDescription}
              tooltip={EXPERIMENTAL.canvasTooltip}
              checked={experimentalSettings.canvasEnabled}
              onCheckedChange={setExperimentalCanvasEnabled}
              disabled={!snapshot}
            />
            <ConfigField
              label={EXPERIMENTAL.canvasPathLabel}
              value={experimentalSettings.canvasPath}
              settingKey="afx.experimental.canvas"
              hint={EXPERIMENTAL.canvasPathHint}
            />
            <div className="rounded-sm border bg-muted/15 p-2">
              <div className="mb-2 flex items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-semibold text-foreground">
                    {EXPERIMENTAL.viewsTitle}
                  </p>
                  <p className="text-[10px] leading-relaxed text-muted-foreground">
                    {EXPERIMENTAL.viewsDescription}
                  </p>
                </div>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={!snapshot || experimentalSettings.workbenchHiddenViews.length === 0}
                  onClick={showAllWorkbenchViews}
                >
                  {EXPERIMENTAL.showAllViewsLabel}
                </Button>
              </div>
              <div className="grid gap-1 sm:grid-cols-2">
                {WORKBENCH_VISIBILITY_VIEW_IDS.map((viewId) => (
                  <SwitchRow
                    key={viewId}
                    id={`experimental-view-${viewId}`}
                    label={WORKBENCH_VIEW_LABELS[viewId]}
                    description=""
                    checked={!experimentalSettings.workbenchHiddenViews.includes(viewId)}
                    onCheckedChange={(visible) => setWorkbenchViewVisible(viewId, visible)}
                    disabled={!snapshot}
                  />
                ))}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => bridgeSend({ type: "chat/openWorkbench", requestId: uid() })}
              >
                <ExternalLink size={12} />
                {EXPERIMENTAL.openWorkbenchLabel}
              </Button>
            </div>
          </SettingsCard>

          {/* ────────────────────────────────────────────────────────────────── */}
          {/* Surface: [ChatSettings.Support]                                    */}
          {/* ────────────────────────────────────────────────────────────────── */}
          <SettingsCard
            id="support"
            icon={Info}
            title={SUPPORT.groupTitle}
            description={SUPPORT.groupDescription}
            badge={workspaceTrustNeedsDecision ? "trust needed" : `${skillCount}`}
            badgeVariant={workspaceTrustNeedsDecision ? "destructive" : "secondary"}
          >
            {/* Diagnostics */}
            <div className="flex flex-col gap-2">
              <p className="text-[11px] font-semibold text-foreground">
                {SUPPORT.diagnosticsTitle}
              </p>
              <p className="text-[10px] text-muted-foreground">{SUPPORT.diagnosticsDescription}</p>
              <ConfigField
                label={SUPPORT.logLevelLabel}
                value={snapshot?.diagnostics.logLevel ?? "info"}
                settingKey="afx.logLevel"
                hint={SUPPORT.logLevelTooltip}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  title={SUPPORT.outputLogTooltip}
                  onClick={openOutputLogs}
                >
                  <FileText size={12} />
                  {SUPPORT.outputLogLabel}
                </Button>
              </div>
            </div>

            {/* Privacy */}
            <div className="mt-2 flex flex-col gap-2 border-t pt-2">
              <p className="text-[11px] font-semibold text-foreground">{SUPPORT.privacyTitle}</p>
              <SwitchRow
                id="telemetry-enabled"
                label={SUPPORT.telemetryLabel}
                description={
                  telemetrySettings.vscodeTelemetryEnabled === false
                    ? SUPPORT.telemetryDisabledByVscodeDescription
                    : SUPPORT.telemetryDescription
                }
                tooltip={SUPPORT.telemetryTooltip}
                checked={telemetrySettings.enabled}
                onCheckedChange={setTelemetryEnabled}
                disabled={!snapshot}
              />
              <ConfigField
                label={SUPPORT.telemetryStatusLabel}
                value={telemetrySettings.effectiveEnabled ? "enabled" : "disabled"}
                settingKey="afx.telemetry.enabled"
                hint={
                  telemetrySettings.vscodeTelemetryEnabled === false
                    ? SUPPORT.telemetryStatusDisabledByVscodeHint
                    : SUPPORT.telemetryStatusHint
                }
              />
            </div>

            {/* About */}
            <div className="mt-2 flex flex-col gap-2 border-t pt-2">
              <p className="text-[11px] font-semibold text-foreground">{SUPPORT.aboutTitle}</p>
              <ConfigField label="Version" value={snapshot?.about.extensionVersion ?? "?"} />
              <ConfigField
                label="Bundled AFX skills"
                value={snapshot?.about.bundledAfxSkillsVersion ?? "?"}
                hint="The tagged AgenticFlowX skill-pack version bundled into the extension resources."
              />
              <ConfigField
                label="Bundled Pi npm"
                value={snapshot?.about.bundledPiNpmVersion ?? "?"}
                hint="The Pi coding-agent package version bundled into the extension resources."
              />
              <p
                className="text-[10px] leading-relaxed text-muted-foreground"
                title={SUPPORT.piTelemetryTooltip}
              >
                {SUPPORT.piTelemetryNote}
              </p>
              <a
                href="https://github.com/AgenticFlowX/agenticflowx/issues"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-[10px] text-afx-brand hover:underline"
              >
                <ExternalLink size={11} />
                {SUPPORT.reportIssueLabel}
              </a>
            </div>

            <SkillsDisclosure
              groups={groups}
              skills={snapshot?.skills}
              disabled={runtimeControlsDisabled}
              onInsertCommand={onInsertCommand}
              onRefresh={refreshSkills}
              onCreateSkill={createSkill}
              onSetProjectTrust={setProjectTrust}
              skillCount={skillCount}
              forceOpen={workspaceTrustNeedsDecision}
            />
          </SettingsCard>
        </div>
      </div>
    </TooltipProvider>
  );
}

// ─── Info tooltip ────────────────────────────────────────────────────────────

function InfoTooltip({
  content,
  side = "top",
}: {
  content: string;
  side?: "top" | "bottom" | "left" | "right";
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={content}
          className="inline-flex shrink-0 items-center justify-center text-muted-foreground/70 hover:text-muted-foreground focus-visible:outline-none"
        >
          <Info size={11} />
        </button>
      </TooltipTrigger>
      <TooltipContent side={side} className="max-w-[220px] text-[11px] leading-snug">
        {content}
      </TooltipContent>
    </Tooltip>
  );
}

// ─── Status pill ─────────────────────────────────────────────────────────────

function StatusPill({
  on,
  label,
  tooltip,
  onClick,
}: {
  on: boolean;
  label: string;
  tooltip: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      title={tooltip}
      aria-label={tooltip}
      onClick={onClick}
      className={cn(
        "flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-[10px] transition-colors",
        on
          ? "border-afx-success/40 bg-afx-success/10 text-afx-success"
          : "border-border/70 bg-card/35 text-muted-foreground",
        onClick && "cursor-pointer hover:bg-muted/50",
        !onClick && "cursor-default",
      )}
    >
      <span
        className={cn("h-1.5 w-1.5 rounded-full", on ? "bg-afx-success" : "bg-muted-foreground")}
      />
      {label}
    </button>
  );
}

// ─── Instance card ────────────────────────────────────────────────────────────

function InstanceCard({
  title,
  description,
  tooltip,
  status,
  statusLabel,
  children,
}: {
  title: string;
  description: string;
  tooltip: string;
  status: "ready" | "warn" | "off";
  statusLabel: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-md border bg-card/25 px-2.5 py-2.5">
      <div className="mb-2 flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[12px] font-semibold text-foreground">{title}</span>
            {tooltip && <InfoTooltip content={tooltip} />}
            <Badge
              variant={status === "ready" ? "default" : "outline"}
              className={cn(
                "shrink-0 text-[9px]",
                status === "ready" && "bg-afx-success/20 text-afx-success",
                status === "warn" && "border-amber-500/40 text-amber-500",
              )}
            >
              {statusLabel}
            </Badge>
          </div>
          <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">{description}</p>
        </div>
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}

// ─── Troubleshoot disclosure ──────────────────────────────────────────────────

function TroubleshootDisclosure({ actions }: { actions?: AgentRecoveryActions }) {
  return (
    <details className="group rounded-md border bg-card/25 px-2.5 py-2">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-[11px] text-muted-foreground marker:hidden hover:text-foreground">
        <span>{RUNTIMES.troubleshootLabel} ▾</span>
      </summary>
      <div className="mt-2">
        <RuntimeRecoveryButtonGrid actions={actions} />
      </div>
    </details>
  );
}

// ─── Setup/readiness cards ───────────────────────────────────────────────────

function SettingsSetupCard() {
  return (
    <SettingsCard
      icon={LoaderCircle}
      title="Checking agent runtime"
      description="Runtime controls will unlock after readiness is confirmed."
    >
      <div className="flex items-start gap-2 rounded-sm border border-afx-brand-soft/30 bg-afx-brand-soft/5 px-2 py-2 text-[11px] text-muted-foreground">
        <LoaderCircle size={13} className="mt-0.5 shrink-0 animate-spin text-afx-brand-soft" />
        <span>
          Loading settings, providers, and command metadata from the active agent connection.
        </span>
      </div>
    </SettingsCard>
  );
}

function SettingsConnectPanel({
  runtimeUnconfigured,
  hasUsableRuntime,
  hostedKeyCount,
  customProviderCount,
  rpcConnected,
  rpcEnabled,
  recoveryActions,
  providers,
  onHostedKey,
  onHostedProvider,
  onCustomEndpoint,
  onRuntimes,
}: {
  runtimeUnconfigured: boolean;
  hasUsableRuntime: boolean;
  hostedKeyCount: number;
  customProviderCount: number;
  rpcConnected: boolean;
  rpcEnabled: boolean;
  recoveryActions?: AgentRecoveryActions;
  providers: SettingsSnapshot["providers"];
  onHostedKey: () => void;
  onHostedProvider: (providerId: string) => void;
  onCustomEndpoint: () => void;
  onRuntimes: () => void;
}) {
  const quickProviders = QUICK_HOSTED_PROVIDER_IDS.map((id) =>
    providers.find((provider) => provider.id === id),
  ).filter((provider): provider is SettingsSnapshot["providers"][number] => Boolean(provider));
  const title = hasUsableRuntime ? CONNECT.readyTitle : CONNECT.welcomeTitle;
  const description = hasUsableRuntime ? CONNECT.readyDescription : CONNECT.welcomeDescription;
  const hostedAction = hasUsableRuntime ? CONNECT.manageHostedAction : CONNECT.hostedAction;

  return (
    <div
      id="settings-connect"
      data-testid="settings-connect-panel"
      className={cn(
        "rounded-md border px-3 py-3",
        hasUsableRuntime
          ? "border-afx-success/25 bg-afx-success/5"
          : "border-amber-500/30 bg-amber-500/5",
      )}
    >
      <div className="flex items-start gap-2">
        {hasUsableRuntime ? (
          <KeyRound size={14} className="mt-0.5 shrink-0 text-afx-success" />
        ) : (
          <AlertTriangle size={14} className="mt-0.5 shrink-0 text-amber-500" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-foreground">{title}</p>
          {runtimeUnconfigured ? (
            <p className="mt-0.5 text-[11px] font-medium text-amber-600">
              {CONNECT.noRuntimeLabel}
            </p>
          ) : null}
          <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{description}</p>
          <div className="mt-2 grid gap-1.5 @[420px]:grid-cols-3">
            <ConnectChoice
              icon={KeyRound}
              title={CONNECT.hostedTitle}
              description={CONNECT.hostedDescription}
              action={hostedAction}
              onClick={onHostedKey}
            />
            <ConnectChoice
              icon={Server}
              title={CONNECT.customTitle}
              description={CONNECT.customDescription}
              action={CONNECT.customAction}
              onClick={onCustomEndpoint}
            />
            <ConnectChoice
              icon={PlugZap}
              title={CONNECT.localTitle}
              description={CONNECT.localDescription}
              action={CONNECT.localAction}
              onClick={onRuntimes}
            />
          </div>
          <div className="mt-2 flex flex-wrap gap-1">
            <ConnectionStat label={CONNECT.statsHosted} value={hostedKeyCount} />
            <ConnectionStat label={CONNECT.statsCustom} value={customProviderCount} />
            <ConnectionStat
              label={CONNECT.statsPi}
              value={rpcConnected ? "ready" : rpcEnabled ? "on" : "off"}
            />
          </div>
          {quickProviders.length > 0 ? (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                {CONNECT.quickProviderLabel}
              </span>
              {quickProviders.map((provider) => (
                <button
                  key={provider.id}
                  type="button"
                  className="rounded-sm border border-border/70 bg-card/35 px-1.5 py-0.5 text-[10px] text-foreground transition-colors hover:border-afx-brand/40 hover:bg-afx-brand/10"
                  onClick={() => onHostedProvider(provider.id)}
                >
                  {provider.displayName ?? providerLabel(provider.id)}
                </button>
              ))}
            </div>
          ) : null}
          <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
            {CONNECT.secretNote}
          </p>
          {runtimeUnconfigured && rpcEnabled ? (
            <div className="mt-3 rounded-md border border-afx-brand-soft/25 bg-background/50 px-2.5 py-2">
              <div className="flex items-start gap-2">
                <PlugZap size={13} className="mt-0.5 shrink-0 text-afx-brand-soft" />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-foreground">
                    Pi RPC recovery controls
                  </p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                    Visible while Pi RPC is enabled but no runtime is found.
                  </p>
                </div>
              </div>
              <RuntimeRecoveryButtonGrid actions={recoveryActions} className="mt-2" />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function ConnectChoice({
  icon: Icon,
  title,
  description,
  action,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="flex min-w-0 flex-col gap-1 rounded-md border bg-card/35 px-2 py-2 text-left transition-colors hover:border-afx-brand/40 hover:bg-card/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring/50"
      onClick={onClick}
    >
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon size={12} className="shrink-0 text-afx-brand-soft" />
        <span className="truncate text-[11px] font-semibold text-foreground">{title}</span>
      </span>
      <span className="text-[10px] leading-snug text-muted-foreground">{description}</span>
      <span className="font-mono text-[9px] uppercase tracking-[0.1em] text-afx-brand-soft">
        {action}
      </span>
    </button>
  );
}

function ConnectionStat({ label, value }: { label: string; value: number | string }) {
  return (
    <span className="rounded-sm border border-border/70 bg-background/40 px-1.5 py-0.5 text-[10px] text-muted-foreground">
      {label}: <span className="font-mono text-foreground">{value}</span>
    </span>
  );
}

function RuntimeRecoveryButtonGrid({
  actions,
  className,
}: {
  actions?: AgentRecoveryActions;
  className?: string;
}) {
  return (
    <div className={cn("grid grid-cols-2 gap-1.5 @[280px]:flex @[280px]:flex-wrap", className)}>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="min-w-0 justify-start"
        title={RUNTIMES.rpcReconnectTooltip}
        disabled={!actions?.onRetryConnection}
        onClick={actions?.onRetryConnection}
      >
        <RefreshCw size={12} />
        <span className="truncate">Reconnect</span>
      </Button>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="min-w-0 justify-start"
        title={RUNTIMES.rpcRestartTooltip}
        disabled={!actions?.onRestartAgent}
        onClick={actions?.onRestartAgent}
      >
        <Zap size={12} />
        <span className="truncate">Restart</span>
      </Button>
      <Button
        type="button"
        size="xs"
        variant="outline"
        className="min-w-0 justify-start"
        title={RUNTIMES.rpcReloadTooltip}
        disabled={!actions?.onReloadHost}
        onClick={actions?.onReloadHost}
      >
        <RotateCcw size={12} />
        <span className="truncate">Reload</span>
      </Button>
    </div>
  );
}

// ─── Shared UI primitives ────────────────────────────────────────────────────

/**
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-COMPONENT-FORM-ROWS] [DES-SETTINGS-SURFACE-MAP]
 */
function SettingsCard({
  id,
  icon: Icon,
  title,
  description,
  badge,
  badgeVariant = "secondary",
  children,
}: {
  id?: string;
  icon: LucideIcon;
  title: string;
  description: string;
  badge?: string;
  badgeVariant?: ComponentProps<typeof Badge>["variant"];
  children: ReactNode;
}) {
  return (
    <Card
      id={id ? `settings-${id}` : undefined}
      size="sm"
      className="scroll-mt-28 rounded-none border-x-0 border-t-0 bg-transparent py-0 shadow-none ring-0"
    >
      <CardHeader className="px-1 pb-2">
        <CardTitle className="flex items-start gap-2">
          <span className="afx-surface-card mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md border">
            <Icon size={13} className="text-afx-brand-soft" />
          </span>
          <div className="min-w-0 flex-1">
            <span className="block text-[13px]">{title}</span>
            <CardDescription className="mt-0.5">{description}</CardDescription>
          </div>
          {badge ? <Badge variant={badgeVariant}>{badge}</Badge> : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 px-1 pt-1 pb-4">{children}</CardContent>
    </Card>
  );
}

function ProviderStat({ label, value }: { label: string; value: number }) {
  return (
    <div className="min-w-0 rounded-sm border bg-card/45 px-1 py-1.5">
      <span className="block truncate text-[8px] uppercase tracking-[0.06em] text-muted-foreground">
        {label}
      </span>
      <span className="font-mono text-xs text-foreground">{value}</span>
    </div>
  );
}

function ProviderFilterButton({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "rounded-sm border px-2 py-1 text-[10px] transition-colors",
        active
          ? "border-afx-brand/40 bg-afx-brand/10 text-afx-brand"
          : "border-border/70 bg-card/35 text-muted-foreground hover:bg-muted/50 hover:text-foreground",
      )}
    >
      {label} <span className="font-mono opacity-70">{count}</span>
    </button>
  );
}

/**
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-COMPONENT-FORM-ROWS]
 */
function ConfigField({
  label,
  value,
  settingKey,
  actionLabel,
  hint,
}: {
  label: string;
  value: string;
  actionLabel?: string;
  hint?: string;
  settingKey?:
    | "afx.agentBinaryPath"
    | "afx.agentEphemeralSession"
    | "afx.rpc.enabled"
    | "afx.sessionDir"
    | "afx.sdk.enabled"
    | "afx.sdk.defaultModel"
    | "afx.model.defaultSelection"
    | "afx.sdk.ollamaBaseUrl"
    | "afx.runtime.responseStartTimeoutMs"
    | "afx.debugPerf"
    | "afx.logLevel"
    | "afx.theme"
    | "afx.style"
    | "afx.experimental.canvas"
    | "afx.telemetry.enabled";
}) {
  return (
    <div className="afx-field-surface rounded-md border px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-[11px] text-muted-foreground">
          <Folder size={11} className="shrink-0 opacity-60" />
          <span className="truncate">{label}</span>
        </span>
        {settingKey ? (
          <Button
            type="button"
            size={actionLabel ? "sm" : "icon-xs"}
            variant="ghost"
            className="shrink-0"
            aria-label={`Open ${settingKey} setting`}
            onClick={() =>
              bridgeSend({ type: "chat/openSettings", requestId: uid(), key: settingKey })
            }
          >
            <ExternalLink size={11} />
            {actionLabel ? <span>{actionLabel}</span> : null}
          </Button>
        ) : null}
      </div>
      <p className="mt-1 break-all font-mono text-[10px] text-foreground">{value}</p>
      {hint ? (
        <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

/**
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1] [NFR-3]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-COMPONENT-FORM-ROWS]
 */
/**
 * Usage-warning thresholds. Deliberately settings-local (webview localStorage,
 * not round-tripped through the host) — the one exception to settings
 * round-tripping; the chat surface reads the same storage key.
 *
 * @see docs/specs/900-fleet/17-release-hardening-pi-features/17-release-hardening-pi-features.md [FR-25]
 */
function UsageWarningRows() {
  const [config, setConfig] = useState<UsageWarningConfig>(() => readUsageWarningConfig());

  function update(next: UsageWarningConfig): void {
    setConfig(next);
    writeUsageWarningConfig(next);
  }

  function parseThreshold(raw: string): number | null {
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  }

  return (
    <div className="flex flex-col gap-2">
      <SwitchRow
        id="usage-warning"
        label="Usage warning"
        sublabel="(this window only)"
        description="Warn once per session when the session cost or context usage passes a threshold."
        checked={config.enabled}
        onCheckedChange={(enabled) => update({ ...config, enabled })}
      />
      {config.enabled ? (
        <div className="afx-field-surface flex flex-col gap-2 rounded-md border px-2.5 py-2">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="usage-warning-cost" className="text-[11px]">
              Session cost (USD)
            </Label>
            <Input
              id="usage-warning-cost"
              type="number"
              min="0"
              step="0.5"
              placeholder="e.g. 5"
              className="h-6 w-24 text-[11px]"
              defaultValue={config.costUsd ?? ""}
              onChange={(event) =>
                update({ ...config, costUsd: parseThreshold(event.currentTarget.value) })
              }
            />
          </div>
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="usage-warning-context" className="text-[11px]">
              Context usage (%)
            </Label>
            <Input
              id="usage-warning-context"
              type="number"
              min="0"
              max="100"
              step="5"
              placeholder="e.g. 80"
              className="h-6 w-24 text-[11px]"
              defaultValue={config.contextPercent ?? ""}
              onChange={(event) =>
                update({ ...config, contextPercent: parseThreshold(event.currentTarget.value) })
              }
            />
          </div>
          <p className="text-[10px] text-muted-foreground">
            Leave a field empty to skip that check. The composer footer highlights when a threshold
            is crossed.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function SwitchRow({
  id,
  label,
  sublabel,
  description,
  tooltip,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string;
  label: string;
  sublabel?: string;
  description: string;
  tooltip?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div className="afx-field-surface flex items-start justify-between gap-3 rounded-md border px-2.5 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5 leading-snug">
        <div className="flex items-center gap-1.5">
          <Label htmlFor={id} className="text-[11px]">
            {label}
          </Label>
          {sublabel && <span className="text-[9px] text-muted-foreground">{sublabel}</span>}
          {tooltip && <InfoTooltip content={tooltip} />}
        </div>
        <p className="text-[10px] text-muted-foreground">{description}</p>
      </div>
      <Switch
        id={id}
        size="sm"
        className="mt-0.5 shrink-0"
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
        aria-label={label}
      />
    </div>
  );
}

/**
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1] [FR-4] [NFR-3]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-COMPONENT-FORM-ROWS]
 */
function SelectRow({
  id,
  label,
  labelIcon,
  sublabel,
  description,
  tooltip,
  value,
  onChange,
  disabled,
  placeholderShown,
  options,
}: {
  id: string;
  label: string;
  labelIcon?: ReactNode;
  sublabel?: string;
  description: string;
  tooltip?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholderShown?: boolean;
  options: ReadonlyArray<{ value: string; label: string }>;
}) {
  return (
    <div className="afx-field-surface flex flex-col gap-1.5 rounded-md border px-2.5 py-2">
      <div className="flex flex-col gap-0.5 leading-snug">
        <div className="flex items-center gap-1.5">
          <Label htmlFor={id} className="flex items-center gap-1.5 text-[11px]">
            {labelIcon}
            {label}
          </Label>
          {sublabel && <span className="text-[9px] text-muted-foreground">{sublabel}</span>}
          {tooltip && <InfoTooltip content={tooltip} />}
        </div>
        <p className="text-[10px] text-muted-foreground">{description}</p>
      </div>
      <NativeSelect
        id={id}
        size="sm"
        className="w-full"
        value={value}
        onChange={(e) => onChange(e.currentTarget.value)}
        disabled={disabled}
        aria-label={label}
      >
        {placeholderShown && <NativeSelectOption value="">—</NativeSelectOption>}
        {options.map((opt) => (
          <NativeSelectOption key={opt.value} value={opt.value}>
            {opt.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

/**
 * @see docs/specs/214-app-chat-settings/spec.md [FR-1] [FR-2]
 * @see docs/specs/214-app-chat-settings/design.md [DES-SETTINGS-SURFACE-SKILLS]
 */
function SkillsDisclosure({
  groups,
  skills,
  disabled,
  onInsertCommand,
  onRefresh,
  onCreateSkill,
  onSetProjectTrust,
  skillCount,
  forceOpen,
}: {
  groups: ReturnType<typeof groupCommands>;
  skills?: SettingsSnapshot["skills"];
  disabled?: boolean;
  onInsertCommand?: (commandText: string) => void;
  onRefresh: () => void;
  onCreateSkill: () => void;
  onSetProjectTrust: (value: NonNullable<SettingsSnapshot["skills"]>["projectTrust"]) => void;
  skillCount: number;
  forceOpen?: boolean;
}) {
  const allCommands = [
    ...groups.afx,
    ...groups.globalSkills,
    ...groups.workspaceSkills,
    ...groups.customSkills,
    ...groups.otherSkills,
    ...groups.extension,
    ...groups.prompt,
  ];
  const duplicates = duplicateCommandNames(allCommands);
  const workspaceSkillsBlocked = Boolean(
    skills &&
    skills.workspacePaths.some((entry) => entry.exists) &&
    skills.effectiveProjectTrust !== "trust",
  );
  return (
    <details
      data-testid="settings-skills-disclosure"
      className="group mt-2 rounded-md border bg-muted/10"
      open={forceOpen ? true : undefined}
    >
      <summary className="flex cursor-pointer list-none items-start justify-between gap-2 px-2.5 py-2 marker:hidden">
        <span className="min-w-0">
          <span className="block text-[11px] font-semibold text-foreground">
            {SUPPORT.skillsTitle}
          </span>
          <span className="mt-0.5 block text-[10px] leading-relaxed text-muted-foreground">
            {SUPPORT.skillsDescription}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
          {skillCount} items
          <ChevronDown size={12} className="transition-transform group-open:rotate-180" />
        </span>
      </summary>
      <div className="flex flex-col gap-2 border-t px-2.5 py-2">
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="xs" variant="outline" onClick={onRefresh}>
            <RefreshCw size={12} />
            Refresh
          </Button>
          <Button type="button" size="xs" variant="outline" onClick={onCreateSkill}>
            <Plus size={12} />
            Create skill
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() =>
              bridgeSend({
                type: "chat/openSettings",
                requestId: uid(),
                key: "afx.skills.extraPaths",
              })
            }
          >
            <ExternalLink size={12} />
            Custom paths
          </Button>
        </div>
        {skills ? (
          <SkillTrustPanel
            skills={skills}
            disabled={disabled}
            onSetProjectTrust={onSetProjectTrust}
          />
        ) : null}
        {workspaceSkillsBlocked ? (
          <CommandGroup
            title="Workspace skills"
            titleTooltip={SUPPORT.piSkillsTooltip}
            commands={groups.workspaceSkills}
            disabled
            disabledReason="Read-only: workspace skill commands are blocked until this workspace is trusted."
            onInsertCommand={onInsertCommand}
          />
        ) : null}
        {duplicates.length > 0 ? (
          <p className="rounded-sm border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] text-amber-700 dark:text-amber-200">
            Duplicate command names: {duplicates.join(", ")}
          </p>
        ) : null}
        {skills ? (
          <div className="grid gap-2 md:grid-cols-2">
            <SkillPathGroup
              title="AFX skills"
              paths={[
                {
                  kind: "afx",
                  label: "Bundled AFX skills",
                  path: skills.bundledSkillsPath,
                  exists: skills.bundledSkillCount > 0,
                },
              ]}
            />
            <SkillPathGroup title="Global skills" paths={skills.globalPaths} />
            <SkillPathGroup title="Workspace skills" paths={skills.workspacePaths} />
            <SkillPathGroup title="Custom skills" paths={skills.customPaths} />
          </div>
        ) : null}
        <CommandGroup
          title={SUPPORT.afxSkillsLabel}
          titleTooltip={SUPPORT.afxSkillsTooltip}
          commands={groups.afx}
          disabled={disabled}
          onInsertCommand={onInsertCommand}
        />
        <CommandGroup
          title="Global skills"
          titleTooltip={SUPPORT.piSkillsTooltip}
          commands={groups.globalSkills}
          disabled={disabled}
          onInsertCommand={onInsertCommand}
        />
        {!workspaceSkillsBlocked ? (
          <CommandGroup
            title="Workspace skills"
            titleTooltip={SUPPORT.piSkillsTooltip}
            commands={groups.workspaceSkills}
            disabled={disabled}
            onInsertCommand={onInsertCommand}
          />
        ) : null}
        <CommandGroup
          title="Custom skills"
          titleTooltip={SUPPORT.piSkillsTooltip}
          commands={groups.customSkills}
          disabled={disabled}
          onInsertCommand={onInsertCommand}
        />
        <CommandGroup
          title="Other skills"
          titleTooltip={SUPPORT.piSkillsTooltip}
          commands={groups.otherSkills}
          disabled={disabled}
          onInsertCommand={onInsertCommand}
        />
        <CommandGroup
          title={SUPPORT.extensionCommandsLabel}
          titleTooltip={SUPPORT.extensionCommandsTooltip}
          commands={groups.extension}
          disabled={disabled}
          onInsertCommand={onInsertCommand}
        />
        <CommandGroup
          title={SUPPORT.promptTemplatesLabel}
          titleTooltip={SUPPORT.promptTemplatesTooltip}
          commands={groups.prompt}
          disabled={disabled}
          onInsertCommand={onInsertCommand}
        />
        <div className="flex flex-col gap-1">
          <GroupTitle label="Actions" count={ACTIONS.length} />
          {ACTIONS.map((action) => (
            <button
              key={action.name}
              type="button"
              onClick={() => bridgeSend({ type: action.message })}
              disabled={disabled}
              title={action.name === "/new" ? SUPPORT.newSessionTooltip : SUPPORT.abortTooltip}
              className="flex items-center justify-between gap-2 border-b border-border/50 px-0.5 py-1.5 text-left hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50 last:border-b-0"
            >
              <span className="min-w-0">
                <span className="block font-mono text-[11px]">{action.name}</span>
                <span className="block text-[10px] text-muted-foreground">
                  {action.description}
                </span>
              </span>
              <Badge variant="outline" className="shrink-0 text-[9px]">
                action
              </Badge>
            </button>
          ))}
        </div>
      </div>
    </details>
  );
}

function SkillTrustPanel({
  skills,
  disabled,
  onSetProjectTrust,
}: {
  skills: NonNullable<SettingsSnapshot["skills"]>;
  disabled?: boolean;
  onSetProjectTrust: (value: NonNullable<SettingsSnapshot["skills"]>["projectTrust"]) => void;
}) {
  const workspaceHasPaths = skills.workspacePaths.some((entry) => entry.exists);
  const needsDecision =
    workspaceHasPaths && skills.projectTrust === "ask" && skills.effectiveProjectTrust === "ignore";
  return (
    <div
      className={cn(
        "rounded-md border bg-card/35 px-2 py-2",
        needsDecision && "border-amber-500/40 bg-amber-500/10",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-semibold">Project trust</span>
        <div className="flex flex-wrap gap-1">
          <Badge variant={skills.effectiveProjectTrust === "trust" ? "default" : "outline"}>
            effective: {skills.effectiveProjectTrust}
          </Badge>
          <Badge variant="outline">policy: {skills.projectTrust}</Badge>
        </div>
      </div>
      <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">
        {needsDecision
          ? "Workspace Pi resources are blocked until you choose. Trust this workspace to load its skills, or ignore it to keep them disabled."
          : workspaceHasPaths
            ? "Workspace Pi resources are present; trust controls whether Pi loads them."
            : "No workspace Pi skill folders were found."}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Button
          type="button"
          size="xs"
          variant={skills.projectTrust === "trust" ? "default" : "outline"}
          disabled={disabled}
          onClick={() => onSetProjectTrust("trust")}
        >
          Trust workspace
        </Button>
        <Button
          type="button"
          size="xs"
          variant={skills.projectTrust === "ignore" ? "default" : "outline"}
          disabled={disabled}
          onClick={() => onSetProjectTrust("ignore")}
        >
          Ignore workspace
        </Button>
        <Button
          type="button"
          size="xs"
          variant={skills.projectTrust === "ask" ? "default" : "ghost"}
          disabled={disabled}
          onClick={() => onSetProjectTrust("ask")}
        >
          Ask
        </Button>
      </div>
    </div>
  );
}

type SkillPathSnapshot = NonNullable<SettingsSnapshot["skills"]>["globalPaths"][number];

function SkillPathGroup({ title, paths }: { title: string; paths: readonly SkillPathSnapshot[] }) {
  if (paths.length === 0) return null;
  return (
    <div className="rounded-md border bg-card/35 px-2 py-2">
      <GroupTitle label={title} count={paths.length} />
      <div className="mt-1 flex flex-col gap-1">
        {paths.map((entry) => (
          <div
            key={`${entry.kind}:${entry.path}`}
            className="border-b border-border/50 py-1 last:border-b-0"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[10px] font-medium">{entry.label}</span>
              <span className="flex shrink-0 gap-1">
                <Badge variant={entry.exists ? "default" : "outline"}>
                  {entry.exists ? (entry.trusted === false ? "found" : "loaded") : "missing"}
                </Badge>
                {entry.trusted !== undefined ? (
                  <Badge variant={entry.trusted ? "default" : "outline"}>
                    {entry.trusted ? "trusted" : "blocked"}
                  </Badge>
                ) : null}
              </span>
            </div>
            <p className="mt-0.5 break-all font-mono text-[9px] text-muted-foreground">
              {entry.path}
            </p>
            <div className="mt-1 flex gap-1">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() =>
                  bridgeSend({ type: "skills/openPath", requestId: uid(), path: entry.path })
                }
              >
                <ExternalLink size={11} />
                Open
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() =>
                  bridgeSend({ type: "skills/revealPath", requestId: uid(), path: entry.path })
                }
              >
                <Folder size={11} />
                Reveal
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function CommandGroup({
  title,
  titleTooltip,
  commands,
  disabled,
  disabledReason,
  onInsertCommand,
}: {
  title: string;
  titleTooltip?: string;
  commands: readonly AgentCommand[];
  disabled?: boolean;
  disabledReason?: string;
  onInsertCommand?: (commandText: string) => void;
}) {
  if (commands.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <GroupTitle label={title} tooltip={titleTooltip} count={commands.length} />
      {disabledReason ? (
        <p
          role="status"
          className="rounded-sm border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] leading-relaxed text-amber-700 dark:text-amber-200"
        >
          {disabledReason}
        </p>
      ) : null}
      {commands.map((command) => {
        const display = displayCommandName(command);
        const sourceInfo = command.sourceInfo;
        return (
          <div
            key={`${command.source}:${command.name}:${sourceInfo?.path ?? ""}`}
            className="border-b border-border/50 py-1.5 last:border-b-0"
          >
            <button
              type="button"
              onClick={() => onInsertCommand?.(display)}
              disabled={disabled}
              className="flex w-full items-center justify-between gap-2 px-0.5 py-0.5 text-left hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="min-w-0">
                <span className="block truncate font-mono text-[11px]">{display}</span>
                {command.description ? (
                  <span className="block truncate text-[10px] text-muted-foreground">
                    {command.description}
                  </span>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {sourceInfo?.scope ? (
                  <Badge variant="outline" className="text-[9px]">
                    {sourceInfo.scope}
                  </Badge>
                ) : null}
                <Badge variant="outline" className="text-[9px]">
                  {sourceInfo?.origin ?? command.source}
                </Badge>
              </span>
            </button>
            {sourceInfo?.path ? (
              <div className="mt-1 flex flex-col items-start gap-1 px-0.5 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <span className="min-w-0 break-words font-mono text-[9px] text-muted-foreground">
                  {sourceInfo.path}
                </span>
                <span className="flex shrink-0 gap-1">
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      bridgeSend({
                        type: "skills/openPath",
                        requestId: uid(),
                        path: sourceInfo.path,
                      })
                    }
                  >
                    <ExternalLink size={11} />
                    Open
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={() =>
                      bridgeSend({
                        type: "skills/revealPath",
                        requestId: uid(),
                        path: sourceInfo.path,
                      })
                    }
                  >
                    <Folder size={11} />
                    Reveal
                  </Button>
                </span>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function GroupTitle({ label, tooltip, count }: { label: string; tooltip?: string; count: number }) {
  return (
    <div className="flex items-center justify-between px-1 pt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
      <div className="flex items-center gap-1">
        <span>{label}</span>
        {tooltip && <InfoTooltip content={tooltip} />}
      </div>
      <span>{count}</span>
    </div>
  );
}

function groupCommands(commands: readonly AgentCommand[]) {
  const skillCommands = commands.filter((cmd) => cmd.source === "skill");
  const isBundledAfx = (cmd: AgentCommand) =>
    cmd.sourceInfo?.scope === "bundled" ||
    (cmd.sourceInfo == null && cmd.name.startsWith("skill:afx-"));
  const afx = skillCommands.filter(isBundledAfx);
  const nonAfxSkills = skillCommands.filter((cmd) => !isBundledAfx(cmd));
  const globalSkills = nonAfxSkills.filter((cmd) => cmd.sourceInfo?.scope === "user");
  const workspaceSkills = nonAfxSkills.filter((cmd) => cmd.sourceInfo?.scope === "project");
  const customSkills = nonAfxSkills.filter((cmd) => cmd.sourceInfo?.scope === "temporary");
  const classified = new Set([...globalSkills, ...workspaceSkills, ...customSkills]);
  return {
    afx,
    globalSkills,
    workspaceSkills,
    customSkills,
    otherSkills: nonAfxSkills.filter((cmd) => !classified.has(cmd)),
    extension: commands.filter((cmd) => cmd.source === "extension"),
    prompt: commands.filter((cmd) => cmd.source === "prompt"),
  };
}

function duplicateCommandNames(commands: readonly AgentCommand[]): string[] {
  const counts = new Map<string, number>();
  for (const command of commands) {
    counts.set(command.name, (counts.get(command.name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([name]) => displayCommandName({ name }));
}

function providerLabel(provider: string): string {
  return provider.replace(
    /(^|[-_\s])([a-z])/g,
    (_match, prefix: string, char: string) =>
      `${prefix === "-" || prefix === "_" ? " " : prefix}${char.toUpperCase()}`,
  );
}

function uid(): string {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
