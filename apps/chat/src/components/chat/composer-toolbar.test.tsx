/**
 * ComposerToolbar tests.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-FILES] [DES-UI]
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { AgentModel } from "@afx/shared";

import { ComposerToolbar } from "./composer-toolbar";

const model: AgentModel = {
  provider: "anthropic",
  id: "claude-opus-4",
  name: "Claude Opus 4",
  contextWindow: 200000,
  maxTokens: 8192,
  reasoning: true,
  source: "api-provider",
};

describe("ComposerToolbar", () => {
  it("renders grouped toolbar controls and dispatches mention/attach actions", () => {
    const onOpenMentionPicker = vi.fn();
    const onOpenAttachmentPicker = vi.fn();

    render(
      <ComposerToolbar
        isSystemCommand={false}
        disabled={false}
        models={[model]}
        selectedModel={model}
        thinkingLevel="medium"
        workspaceMode="code"
        onOpenMentionPicker={onOpenMentionPicker}
        onOpenAttachmentPicker={onOpenAttachmentPicker}
        onSelectModel={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onWorkspaceModeChange={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Mention file" }));
    expect(onOpenMentionPicker).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: "Attach image" }));
    expect(onOpenAttachmentPicker).toHaveBeenCalledTimes(1);

    expect(screen.getByRole("button", { name: /Model: Claude Opus 4/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Workspace mode: Code" })).toHaveTextContent(
      "Code mode",
    );
    expect(screen.getAllByTestId("composer-toolbar-divider")).toHaveLength(2);
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("shows the active file as a toggle chip in the toolbar and hides it without a file", () => {
    const onToggle = vi.fn();
    const props = {
      isSystemCommand: false,
      disabled: false,
      models: [model],
      selectedModel: model,
      workspaceMode: "code" as const,
      onOpenMentionPicker: vi.fn(),
      onSelectModel: vi.fn(),
      onSelectThinkingLevel: vi.fn(),
      onWorkspaceModeChange: vi.fn(),
    };
    const file = { hasFile: true, name: "chat.tsx", path: "apps/chat/src/chat.tsx", onToggle };
    const { rerender } = render(
      <ComposerToolbar {...props} fileContext={{ ...file, enabled: true }} />,
    );
    const chip = screen.getByRole("switch", { name: "chat.tsx" });
    expect(chip).toBeChecked();
    fireEvent.click(chip);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(<ComposerToolbar {...props} fileContext={{ ...file, enabled: false }} />);
    expect(screen.getByRole("switch", { name: "chat.tsx" })).not.toBeChecked();

    rerender(
      <ComposerToolbar {...props} fileContext={{ ...file, hasFile: false, enabled: true }} />,
    );
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("omits the attachment trigger until a working picker is supplied", () => {
    render(
      <ComposerToolbar
        isSystemCommand={false}
        disabled={false}
        models={[model]}
        selectedModel={model}
        workspaceMode="code"
        onOpenMentionPicker={vi.fn()}
        onSelectModel={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onWorkspaceModeChange={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Attach image" })).not.toBeInTheDocument();
  });

  it("warns and disables image attachments for known text-only models", () => {
    const onOpenAttachmentPicker = vi.fn();
    const textOnlyModel: AgentModel = { ...model, input: ["text"] };

    render(
      <ComposerToolbar
        isSystemCommand={false}
        disabled={false}
        models={[textOnlyModel]}
        selectedModel={textOnlyModel}
        workspaceMode="code"
        onOpenMentionPicker={vi.fn()}
        onOpenAttachmentPicker={onOpenAttachmentPicker}
        onSelectModel={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onWorkspaceModeChange={vi.fn()}
      />,
    );

    const attach = screen.getByRole("button", {
      name: "Attach image (selected model does not support images)",
    });
    expect(attach).toBeDisabled();
    expect(attach.parentElement).toHaveAttribute(
      "title",
      "Selected model only accepts text. Choose an image-capable model to attach images.",
    );

    fireEvent.click(attach);
    expect(onOpenAttachmentPicker).not.toHaveBeenCalled();
  });

  it("shows shell status instead of mention trigger for system commands", () => {
    render(
      <ComposerToolbar
        isSystemCommand
        disabled={false}
        models={[model]}
        selectedModel={model}
        workspaceMode="code"
        onOpenMentionPicker={vi.fn()}
        onSelectModel={vi.fn()}
        onSelectThinkingLevel={vi.fn()}
        onWorkspaceModeChange={vi.fn()}
      />,
    );

    expect(screen.getByText("Shell")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mention file" })).not.toBeInTheDocument();
  });
});
