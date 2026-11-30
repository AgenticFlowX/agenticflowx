/**
 * Composer attachment strip tests.
 *
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-CONTEXT]
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ComposerAttachmentTray } from "./composer-attachment-tray";

describe("ComposerAttachmentTray", () => {
  it("renders nothing without attachments", () => {
    const { container } = render(<ComposerAttachmentTray attachments={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("lists image attachments with remove buttons", () => {
    const onRemove = vi.fn();
    render(
      <ComposerAttachmentTray
        attachments={[{ id: "a1", kind: "image", name: "shot.png" }]}
        onRemove={onRemove}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove shot.png" }));
    expect(onRemove).toHaveBeenCalledWith("a1");
  });
});
