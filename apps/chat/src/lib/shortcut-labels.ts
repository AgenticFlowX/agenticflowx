/**
 * Platform-aware keyboard shortcut labels for composer hints. The composer
 * accepts both ⌘ and Ctrl; labels follow the host OS so Windows and Linux
 * users see Ctrl/Shift/Enter instead of macOS glyphs.
 *
 * @see docs/specs/211-app-chat-composer/spec.md [FR-1] [FR-2]
 * @see docs/specs/211-app-chat-composer/design.md [DES-COMPOSER-KEYS] [DES-COMPOSER-FOOTER]
 */

/** True only when the platform is positively identified as Windows, Linux or ChromeOS. */
export function isNonMacPlatform(
  platform: string | undefined = globalThis.navigator?.platform,
): boolean {
  return /^(win|linux|x11|cros)/i.test(platform ?? "");
}

const MAC: Record<string, string> = { mod: "⌘", shift: "⇧", enter: "⏎", alt: "⌥" };
const OTHER: Record<string, string> = { mod: "Ctrl", shift: "Shift", enter: "Enter", alt: "Alt" };

/** Formats e.g. `mod+shift+enter` as `⌘⇧⏎` on macOS and `Ctrl+Shift+Enter` elsewhere. */
export function shortcutLabel(combo: string, platform?: string): string {
  const nonMac = isNonMacPlatform(platform ?? globalThis.navigator?.platform);
  const keys = combo.split("+").map((key) => {
    const table = nonMac ? OTHER : MAC;
    return table[key.toLowerCase()] ?? key.toUpperCase();
  });
  return nonMac ? keys.join("+") : keys.join("");
}
