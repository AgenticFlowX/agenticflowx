import { describe, expect, it } from "vitest";

import { isNonMacPlatform, shortcutLabel } from "./shortcut-labels";

describe("shortcut labels", () => {
  it("uses macOS glyphs unless the platform is positively Windows, Linux or ChromeOS", () => {
    expect(shortcutLabel("mod+shift+enter", "MacIntel")).toBe("⌘⇧⏎");
    expect(shortcutLabel("mod+enter", "")).toBe("⌘⏎");
    expect(shortcutLabel("mod+shift+enter", "Win32")).toBe("Ctrl+Shift+Enter");
    expect(shortcutLabel("mod+shift+m", "Linux x86_64")).toBe("Ctrl+Shift+M");
    expect(isNonMacPlatform("CrOS")).toBe(true);
    expect(isNonMacPlatform("MacIntel")).toBe(false);
  });
});
