/**
 * Composer input shell with textarea, shell warning, and toolbar/action slot.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-FILES] [DES-A11Y]
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-KEYS] [DES-COMPOSER-HELPERS]
 */
import {
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useState,
} from "react";

import type { WorkspaceMode } from "@afx/shared";
import { InputGroup, InputGroupAddon, InputGroupTextarea } from "@afx/ui/components/input-group";

import { shortcutLabel } from "../../lib/shortcut-labels";

export interface ComposerInputProps {
  workspaceMode: WorkspaceMode;
  draft: string;
  onChange: (event: ChangeEvent<HTMLTextAreaElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => void;
  placeholder: string;
  disabled: boolean;
  isSystemCommand: boolean;
  describedBy?: string;
  helpers?: ReactNode;
  /** Receives image files pasted or dropped into the composer. */
  onImageFiles?: (files: File[]) => void;
  children: ReactNode;
}

function imageFiles(list: FileList | null | undefined): File[] {
  return Array.from(list ?? []).filter((file) => file.type.startsWith("image/"));
}

export function getComposerPlaceholder({
  isCheckingAgent,
  runtimeUnconfigured,
  rpcEnabled,
  runtimeUnavailable,
  isCompacting,
  isStreaming,
  workspaceMode,
}: {
  isCheckingAgent: boolean;
  runtimeUnconfigured: boolean;
  rpcEnabled: boolean;
  runtimeUnavailable: boolean;
  isCompacting: boolean;
  isStreaming: boolean;
  workspaceMode: WorkspaceMode;
}): string {
  if (isCheckingAgent) return "Waiting for the agent runtime to be ready…";
  if (runtimeUnconfigured) {
    return rpcEnabled
      ? "Configure a provider or fix Pi RPC in Settings…"
      : "Configure an API provider or enable Pi RPC to continue…";
  }
  if (runtimeUnavailable) return "Reconnect the agent runtime to continue…";
  if (isCompacting) return "Compacting session — wait for it to finish…";
  if (workspaceMode === "explore") {
    return isStreaming
      ? "Explore mode is read-only — queue another analysis question…"
      : "Explore mode is read-only — ask about files, risks, or the next step…";
  }
  if (workspaceMode === "spec") {
    return isStreaming
      ? "Spec mode — queue a refinement, validation, or approval question…"
      : "Spec mode — refine specs, evolve designs, or slice tasks…";
  }
  if (isStreaming) return `Queue a follow-up… (${shortcutLabel("mod+enter")} to steer this turn)`;
  return `Ask AFX about this workspace — ${shortcutLabel("mod+shift+enter")} saves a note`;
}

export function ComposerInput({
  workspaceMode,
  draft,
  onChange,
  onKeyDown,
  placeholder,
  disabled,
  isSystemCommand,
  describedBy,
  helpers,
  onImageFiles,
  children,
}: ComposerInputProps) {
  const [dragActive, setDragActive] = useState(false);
  const acceptsImages = Boolean(onImageFiles) && !disabled;
  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    if (!acceptsImages) return;
    const files = imageFiles(event.clipboardData?.files);
    if (files.length === 0) return;
    event.preventDefault();
    onImageFiles?.(files);
  };
  const hasFiles = (event: DragEvent) =>
    Array.from(event.dataTransfer?.types ?? []).includes("Files");
  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!acceptsImages || !hasFiles(event)) return;
    event.preventDefault();
    if (!dragActive) setDragActive(true);
  };
  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    setDragActive(false);
    if (!acceptsImages) return;
    const files = imageFiles(event.dataTransfer?.files);
    if (files.length === 0) return;
    event.preventDefault();
    onImageFiles?.(files);
  };
  return (
    <>
      {helpers}
      <InputGroup
        role="form"
        aria-label="Compose message"
        data-workspace-mode={workspaceMode}
        data-drag-active={dragActive || undefined}
        className="afx-surface-composer @container h-auto flex-col items-stretch data-[drag-active]:ring-2 data-[drag-active]:ring-afx-brand/50"
        onDragOver={handleDragOver}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
      >
        <InputGroupTextarea
          id="afx-chat-composer"
          aria-label="Chat composer"
          aria-describedby={describedBy}
          value={draft}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onPaste={handlePaste}
          placeholder={placeholder}
          disabled={disabled}
          rows={1}
          className="min-h-14 max-h-56"
        />
        {isSystemCommand && (
          <div className="px-3 py-1 text-[10px] text-amber-500/80">
            ⚠ Shell · output is local only
          </div>
        )}
        <InputGroupAddon align="block-end" className="flex-wrap justify-between gap-1">
          {children}
        </InputGroupAddon>
      </InputGroup>
    </>
  );
}
