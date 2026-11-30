/**
 * Attachment strip above the composer input. It renders only while images are
 * attached, so it costs no vertical space otherwise.
 *
 * @see docs/specs/216-app-chat-window-componentization/design.md [DES-DATA] [DES-FILES]
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-CONTEXT]
 */
import { ImageIcon, X } from "lucide-react";

import { cn } from "@afx/ui/lib/utils";

import type { ComposerAttachmentItem } from "./chat.types";

export interface ComposerAttachmentTrayProps {
  attachments: readonly ComposerAttachmentItem[];
  onRemove?: (id: string) => void;
}

const CHIP =
  "inline-flex h-6 max-w-[14rem] min-w-0 items-center gap-1 rounded-md border px-1.5 font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

export function ComposerAttachmentTray({ attachments, onRemove }: ComposerAttachmentTrayProps) {
  if (attachments.length === 0) return null;

  return (
    <div className="mb-1.5 flex flex-wrap gap-1">
      {attachments.length > 0 ? (
        <div role="group" aria-label="Selected attachments" className="contents">
          {attachments.map((item) => (
            <span key={item.id} className={cn(CHIP, "bg-muted/40 text-foreground")}>
              <ImageIcon size={11} aria-hidden className="shrink-0 text-afx-brand-soft" />
              <span className="truncate">{item.name}</span>
              {onRemove ? (
                <button
                  type="button"
                  className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
                  aria-label={`Remove ${item.name}`}
                  onClick={() => onRemove(item.id)}
                >
                  <X size={11} aria-hidden />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
