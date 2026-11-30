/**
 * ComposerActivityBar tests.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-FILES]
 */
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ComposerActivityBar, formatElapsed } from "./composer-activity-bar";

describe("ComposerActivityBar", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders nothing while idle, then thinking, tool and shell states", () => {
    const { container, rerender } = render(
      <ComposerActivityBar thinking={null} isStreaming={false} isSystemCommand={false} />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <ComposerActivityBar
        thinking="Reading the repo and checking component boundaries"
        isStreaming
        isSystemCommand={false}
      />,
    );
    expect(screen.getByText("thinking")).toBeInTheDocument();
    expect(screen.getByText(/checking component boundaries/)).toBeInTheDocument();

    rerender(
      <ComposerActivityBar
        thinking="ignored while a tool runs"
        isStreaming
        isSystemCommand={false}
        activeTool={{
          toolCallId: "t1",
          toolName: "bash",
          status: "running",
          args: { command: "pnpm test" },
        }}
      />,
    );
    expect(screen.getByText("running")).toBeInTheDocument();
    expect(screen.getByText("Running command pnpm test")).toBeInTheDocument();
    expect(screen.queryByText(/ignored while a tool runs/)).not.toBeInTheDocument();

    rerender(<ComposerActivityBar thinking={null} isStreaming={false} isSystemCommand />);
    expect(screen.getByText("Shell")).toBeInTheDocument();
    expect(screen.getByText("local execution")).toBeInTheDocument();
  });

  it("counts elapsed time while a turn streams", () => {
    vi.useFakeTimers();
    render(<ComposerActivityBar thinking={null} isStreaming isSystemCommand={false} />);
    expect(screen.getByLabelText("Elapsed 0s")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByLabelText("Elapsed 1m 05s")).toBeInTheDocument();
  });

  it("formats elapsed time", () => {
    expect(formatElapsed(0)).toBe("0s");
    expect(formatElapsed(59_999)).toBe("59s");
    expect(formatElapsed(125_000)).toBe("2m 05s");
  });
});
