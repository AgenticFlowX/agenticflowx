/**
 * Composer toolbar, grouped left to right: context (mention, attach), model
 * and thinking, workspace mode, then the active-file chip in the free space.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-FILES] [DES-UI]
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-RUNTIME] [DES-COMPOSER-CONTEXT]
 */
import { memo } from "react";

import {
  AtSign,
  ChevronDown,
  Compass,
  FileCheck2,
  FileText,
  type LucideIcon,
  Paperclip,
  Plus,
  SquareTerminal,
  X,
} from "lucide-react";
import { DropdownMenu as DropdownMenuPrimitive } from "radix-ui";

import type { AgentModel, ThinkingLevel, WorkspaceMode } from "@afx/shared";
import { Badge } from "@afx/ui/components/badge";
import { buttonVariants } from "@afx/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
} from "@afx/ui/components/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@afx/ui/components/tooltip";
import { cn } from "@afx/ui/lib/utils";

import type { SettingsOpenTarget } from "../../lib/settings-navigation";
import { ModelCombobox } from "../model-combobox";

export interface ComposerToolbarProps {
  isSystemCommand: boolean;
  disabled: boolean;
  models: readonly AgentModel[];
  selectedModel?: Pick<
    AgentModel,
    "provider" | "id" | "name" | "instanceId" | "authMethod" | "input"
  >;
  thinkingLevel?: ThinkingLevel;
  availableThinkingLevels?: readonly ThinkingLevel[];
  workspaceMode: WorkspaceMode;
  /** Active editor file offered as context; the chip is hidden without one. */
  fileContext?: ComposerFileContext;
  customProviderLabels?: Readonly<Record<string, string>>;
  onOpenMentionPicker: () => void;
  /** Optional attachment trigger; callers omit it until a working picker is available. */
  onOpenAttachmentPicker?: () => void;
  onSelectModel: (model: AgentModel) => void;
  onSelectThinkingLevel: (level: ThinkingLevel) => void;
  onOpenSettings?: (target?: SettingsOpenTarget) => void;
  onWorkspaceModeChange: (mode: WorkspaceMode) => void;
}

export const ComposerToolbar = memo(function ComposerToolbar({
  isSystemCommand,
  disabled,
  models,
  selectedModel,
  thinkingLevel,
  availableThinkingLevels,
  workspaceMode,
  fileContext,
  customProviderLabels,
  onOpenMentionPicker,
  onOpenAttachmentPicker,
  onSelectModel,
  onSelectThinkingLevel,
  onOpenSettings,
  onWorkspaceModeChange,
}: ComposerToolbarProps) {
  const selectedImageSupport = selectedModelSupportsImages(models, selectedModel);
  const attachmentDisabled = disabled || selectedImageSupport === false;
  const attachmentLabel =
    selectedImageSupport === false
      ? "Attach image (selected model does not support images)"
      : "Attach image";
  const attachmentTooltip =
    selectedImageSupport === false
      ? "Selected model only accepts text. Choose an image-capable model to attach images."
      : "Attach files or images to this message.";

  return (
    <TooltipProvider>
      <div className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden @[260px]:gap-1">
        {isSystemCommand ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-amber-500">
            Shell
          </span>
        ) : (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))}
                onClick={onOpenMentionPicker}
                disabled={disabled}
                aria-label="Mention file"
              >
                <AtSign />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start" className="max-w-xs text-left">
              Mention a file in the workspace. Use it to insert the current editor file or pick
              another file to reference in your message.
            </TooltipContent>
          </Tooltip>
        )}
        {onOpenAttachmentPicker ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                className="inline-flex shrink-0"
                title={attachmentTooltip}
                tabIndex={selectedImageSupport === false ? 0 : undefined}
              >
                <button
                  type="button"
                  className={cn(buttonVariants({ variant: "ghost", size: "icon-sm" }))}
                  onClick={onOpenAttachmentPicker}
                  disabled={attachmentDisabled}
                  aria-label={attachmentLabel}
                >
                  <Paperclip />
                </button>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start" className="max-w-xs text-left">
              {attachmentTooltip}
            </TooltipContent>
          </Tooltip>
        ) : null}
        <GroupDivider />
        <ModelCombobox
          models={models}
          value={selectedModel}
          thinkingLevel={thinkingLevel}
          availableThinkingLevels={availableThinkingLevels}
          disabled={disabled}
          onSelect={onSelectModel}
          onSelectThinkingLevel={onSelectThinkingLevel}
          onOpenSettings={onOpenSettings}
          customProviderLabels={customProviderLabels}
        />
        <GroupDivider />
        <ModeToggle mode={workspaceMode} onChange={onWorkspaceModeChange} />
        {fileContext?.hasFile ? <FileContextChip {...fileContext} /> : null}
      </div>
    </TooltipProvider>
  );
});

export interface ComposerFileContext {
  /** False when no editor file is open; the chip is hidden. */
  hasFile: boolean;
  enabled: boolean;
  name: string;
  path: string;
  onToggle: () => void;
}

/** Thin vertical rule between toolbar groups; hidden when the composer is very narrow. */
function GroupDivider() {
  return (
    <span
      aria-hidden="true"
      data-testid="composer-toolbar-divider"
      className="mx-0.5 hidden h-4 w-px shrink-0 bg-border @[260px]:block"
    />
  );
}

/**
 * Resolves whether the selected model accepts image input. `undefined` means
 * capability is unknown (fail-open); `false` means the model is text-only.
 * Shared with the controller's submit gate so both surfaces agree.
 */
export function selectedModelSupportsImages(
  models: readonly AgentModel[],
  selectedModel:
    Pick<AgentModel, "provider" | "id" | "instanceId" | "authMethod" | "input"> | null | undefined,
): boolean | undefined {
  if (!selectedModel) return undefined;
  const model =
    models.find(
      (candidate) =>
        candidate.provider === selectedModel.provider &&
        candidate.id === selectedModel.id &&
        (candidate.instanceId ?? "default") === (selectedModel.instanceId ?? "default") &&
        (candidate.authMethod ?? "default") === (selectedModel.authMethod ?? "default"),
    ) ?? selectedModel;
  return model.input ? model.input.includes("image") : undefined;
}

const WORKSPACE_MODES: ReadonlyArray<{
  value: WorkspaceMode;
  label: string;
  icon: LucideIcon;
  description: string;
  hint?: string;
  badge?: string;
}> = [
  {
    value: "code",
    label: "Code",
    icon: SquareTerminal,
    description: "Default. Full access. The active coding harness can act and edit.",
  },
  {
    value: "explore",
    label: "Explore",
    icon: Compass,
    description: "Read-only. Use it to inspect code, trace behavior, and plan changes.",
    badge: "Experimental",
  },
  {
    value: "spec",
    label: "Spec",
    icon: FileCheck2,
    description: "Plan before you code. Shape -> Design -> Slice -> Build -> Ship.",
    hint: "Starting a new feature? Switch here first.",
    badge: "SDD",
  },
];

function ModeToggle({
  mode,
  onChange,
}: {
  mode: WorkspaceMode;
  onChange: (mode: WorkspaceMode) => void;
}) {
  const current = WORKSPACE_MODES.find((item) => item.value === mode) ?? WORKSPACE_MODES[0];
  const CurrentIcon = current.icon;

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuPrimitive.Trigger
            type="button"
            aria-label={`Workspace mode: ${current.label}`}
            className={cn(
              buttonVariants({ variant: "ghost", size: "sm" }),
              "cn-button min-w-7 max-w-full shrink-0 gap-1 px-1.5",
            )}
          >
            <CurrentIcon size={12} aria-hidden className="shrink-0 text-afx-brand-soft" />
            <span className="hidden max-w-[6.5rem] truncate font-mono text-[10px] tracking-tight @[460px]:inline">
              {current.label} mode
            </span>
            <ChevronDown className="hidden shrink-0 text-muted-foreground @[260px]:block" />
          </DropdownMenuPrimitive.Trigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start" className="max-w-xs text-left">
          {current.value === "explore"
            ? "Explore is experimental and read-only. Use it to inspect code, trace behavior, and plan changes without writes or mutating commands."
            : current.value === "spec"
              ? "Spec mode powers Spec-Driven Development: Shape → Design → Slice → Build → Verify → Ship → Evolve. The agent edits specs, designs, tasks, journals, ADRs, and research notes — your source code stays untouched."
              : "Code is the default full-access coding mode."}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="top" align="start" className="min-w-[15rem]">
        <DropdownMenuLabel className="font-mono uppercase tracking-[0.14em]">
          Mode
        </DropdownMenuLabel>
        <div className="px-2 pb-1 text-[10px] leading-relaxed text-muted-foreground">
          Code is the default. Explore is read-only inspection. Spec is for Spec-Driven Development.
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup
          value={current.value}
          onValueChange={(value) => onChange(value as WorkspaceMode)}
        >
          {WORKSPACE_MODES.map(({ value, label, icon: Icon, description, hint, badge }) => (
            <DropdownMenuRadioItem
              key={value}
              value={value}
              className="items-start gap-2 px-2 py-2"
            >
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-left">
                <div className="flex items-center gap-1.5">
                  <Icon size={12} aria-hidden className="shrink-0 text-afx-brand-soft" />
                  <span className="text-[11px] font-medium text-foreground">{label}</span>
                  {badge ? (
                    <Badge
                      variant="outline"
                      className="h-4 px-1 text-[9px] uppercase tracking-wide"
                    >
                      {badge}
                    </Badge>
                  ) : null}
                </div>
                <span className="text-[10px] leading-snug text-muted-foreground">
                  {description}
                </span>
                {hint ? (
                  <span className="text-[10px] leading-snug text-afx-brand-soft/80">{hint}</span>
                ) : null}
              </div>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Active editor file as a chip. Included: solid chip with ×; excluded: dashed
 * chip with +. Clicking toggles whether new turns include the file.
 */
function FileContextChip({ enabled, name, path, onToggle }: ComposerFileContext) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label={name}
          data-testid="composer-file-context"
          onClick={onToggle}
          className={cn(
            "ml-1 inline-flex h-6 min-w-0 max-w-[10rem] shrink cursor-pointer items-center gap-1 rounded-md border px-1.5 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
            enabled
              ? "border-border bg-muted/40 text-foreground hover:bg-muted/70"
              : "border-dashed border-border/70 text-muted-foreground hover:text-foreground",
          )}
        >
          {enabled ? (
            <FileText size={11} aria-hidden className="shrink-0 text-afx-brand-soft" />
          ) : (
            <Plus size={11} aria-hidden className="shrink-0" />
          )}
          <span className="hidden min-w-0 truncate @[480px]:inline">{name}</span>
          {enabled ? (
            <X
              size={11}
              aria-hidden
              className="hidden shrink-0 text-muted-foreground @[480px]:block"
            />
          ) : null}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" align="start" className="max-w-xs text-left">
        <div className="flex flex-col gap-0.5">
          <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
            {enabled ? "File context on" : "File context off"}
          </span>
          <span className="text-xs">
            {enabled
              ? "New turns automatically include this editor file, which is useful when the answer depends on the current code. Click to leave it out."
              : "Click to include the current editor file in new turns. It is best left on when you are debugging or editing this file."}
          </span>
          <span className="break-all font-mono text-[10px] opacity-70">{path}</span>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}
