/**
 * Chat webview screenshot smoke tests for the full verification gate.
 *
 * @see docs/specs/420-dx-testing/spec.md [FR-1]
 * @see docs/specs/210-app-chat/design.md [DES-TEST]
 */
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";

import { type Page, type TestInfo, expect, test } from "@playwright/test";

import { openMarkdownFile } from "./file-context";

const SCREENSHOT_DIR = resolve(process.cwd(), "../vscode-e2e/artifacts/chat/screenshots");

async function selectMode(page: Page, label: "Code" | "Explore" | "Spec"): Promise<void> {
  await page.getByRole("button", { name: "Workspace mode" }).click();
  await page.getByRole("menuitemradio", { name: new RegExp(label) }).click();
}

async function capture(page: Page, testInfo: TestInfo, name: string) {
  mkdirSync(SCREENSHOT_DIR, { recursive: true });
  const screenshot = await page.screenshot({
    path: resolve(SCREENSHOT_DIR, `${name}.png`),
    fullPage: true,
  });
  await testInfo.attach(`${name}.png`, {
    body: screenshot,
    contentType: "image/png",
  });
  expect(screenshot.length).toBeGreaterThan(10_000);
}

test("captures primary chat surfaces", async ({ page }, testInfo) => {
  // This single visual smoke deliberately walks and attaches every primary
  // surface. Keep its sequential asset budget separate from the 30s product
  // interaction budget used by the rest of the Chat Playwright suite.
  test.setTimeout(60_000);

  const consoleErrors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await expect(page.getByRole("tab", { name: "Chat" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("form", { name: "Compose message" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Workflow: Open" })).toBeVisible();
  await capture(page, testInfo, "chat-desktop");
  const fileContextSwitch = await openMarkdownFile(page);
  await expect(fileContextSwitch).toHaveAttribute("aria-checked", "true");
  await capture(page, testInfo, "chat-file-context-on");
  await fileContextSwitch.click();
  await expect(fileContextSwitch).toHaveAttribute("aria-checked", "false");
  await page.waitForTimeout(150);
  await capture(page, testInfo, "chat-file-context-off");
  await capture(page, testInfo, "chat-code-action-tiles");

  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await page.getByRole("button", { name: "Coding bench" }).click();
  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  const pane = page.getByRole("region", { name: "Conversation" });
  await expect(page.locator('ol[role="log"]')).toContainText("Benchmark refactor slice 24", {
    timeout: 5_000,
  });
  const floatingContext = page.getByTestId("timeline-turn-context").first();
  for (const scrollTop of [120, 180, 240, 320, 420, 560, 720]) {
    await pane.evaluate((node, nextScrollTop) => {
      node.scrollTop = nextScrollTop;
    }, scrollTop);
    await page.waitForTimeout(50);
    if ((await floatingContext.count()) > 0 && (await floatingContext.isVisible())) break;
  }
  await expect(floatingContext).toBeVisible();
  await capture(page, testInfo, "chat-floating-turn-context");
  await page.goto("/");
  await expect(page.getByRole("form", { name: "Compose message" })).toBeVisible();

  await page.getByRole("button", { name: "Ask Intent" }).click();
  await page.getByRole("button", { name: "Preview injected prompt for Ask" }).click();
  await expect(page.getByText(/Mode: Ask/)).toBeVisible();
  await page.waitForTimeout(150);
  await capture(page, testInfo, "intent-code-ask-preview");
  await page.keyboard.press("Escape");
  await page.mouse.move(10, 10);
  await page.getByRole("button", { name: "Architect Intent" }).hover();
  const architectTooltip = page
    .getByRole("tooltip")
    .filter({ hasText: "Short intent guidance - about 30 tokens" });
  await expect(architectTooltip).toBeVisible();
  await capture(page, testInfo, "intent-code-tooltip");
  await page.mouse.move(10, 10);

  await page.getByRole("button", { name: "Code Intent" }).click();
  await selectMode(page, "Explore");
  await expect(page.getByRole("button", { name: "PRD Intent" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");
  await page.mouse.move(10, 10);
  await page.waitForTimeout(500);
  await capture(page, testInfo, "intent-explore-prd");
  await selectMode(page, "Code");
  await page.getByRole("button", { name: "Default Intent" }).click();

  await page.getByRole("tab", { name: "History" }).click();
  await expect(page.getByRole("tab", { name: "History" })).toHaveAttribute("aria-selected", "true");
  await capture(page, testInfo, "history-desktop");

  await page.getByRole("tab", { name: "Settings" }).click();
  await expect(page.getByRole("tab", { name: "Settings" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText("Thinking level")).toBeVisible();
  await capture(page, testInfo, "settings-desktop");
  const timeoutRow = page.getByText("Model warm-up timeout");
  await expect(timeoutRow).toBeVisible();
  await timeoutRow.scrollIntoViewIfNeeded();
  await capture(page, testInfo, "settings-runtime-timeout");
  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await page.getByRole("button", { name: "Empty" }).click();
  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await expect(page.getByText("Debug Panel")).toHaveCount(0);
  await expect(page.getByTestId("settings-connect-panel")).toBeVisible();
  await expect(page.getByText("Welcome to AFX")).toBeVisible();
  await capture(page, testInfo, "settings-connect-empty");
  await page.getByRole("button", { name: "Paste hosted key" }).click();
  await expect(page.getByLabel("API key", { exact: true }).first()).toBeFocused();
  await capture(page, testInfo, "settings-hosted-key-focus");
  await page.getByRole("button", { name: "Add custom endpoint" }).first().click();
  await expect(page.getByText("Endpoint", { exact: true })).toBeVisible();
  await page.getByLabel("Provider id *").scrollIntoViewIfNeeded();
  await capture(page, testInfo, "settings-custom-provider-start");
  await page.getByRole("button", { name: "Support", exact: true }).click();
  const skills = page.getByTestId("settings-skills-disclosure");
  await expect(skills.getByText("Skills & commands")).toBeVisible();
  await expect(skills).not.toHaveAttribute("open", "");
  await expect(skills.getByRole("button", { name: "/afx-task" })).toHaveCount(0);
  await skills.scrollIntoViewIfNeeded();
  await capture(page, testInfo, "settings-skills-collapsed");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("tab", { name: "Chat" }).click();
  await expect(page.getByRole("tab", { name: "Chat" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Settings" })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(page.getByRole("textbox", { name: "Chat composer" })).toBeVisible();
  await capture(page, testInfo, "chat-mobile");
  const mobileFileContextSwitch = await openMarkdownFile(page);
  if ((await mobileFileContextSwitch.getAttribute("aria-checked")) !== "false") {
    await mobileFileContextSwitch.click();
  }
  await expect(mobileFileContextSwitch).toHaveAttribute("aria-checked", "false");
  await capture(page, testInfo, "chat-mobile-file-context-off");
  await mobileFileContextSwitch.click();
  await expect(mobileFileContextSwitch).toHaveAttribute("aria-checked", "true");
  await page.waitForTimeout(150);
  await capture(page, testInfo, "chat-mobile-file-context-on");

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await page.getByRole("button", { name: "Sprint actions" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/Sprint file detected|AFX file detected/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Switch to Spec" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Switch Intent\. Current:/ })).toBeVisible();
  await page.getByRole("button", { name: /Switch Intent\. Current:/ }).click();
  await expect(page.getByRole("menuitemradio", { name: /Architect/ })).toBeVisible();
  await capture(page, testInfo, "intent-doc-actions-switcher-menu");
  await page.getByRole("menuitemradio", { name: /Architect/ }).click();
  await expect(
    page.getByRole("button", { name: "Switch Intent. Current: Architect" }),
  ).toBeVisible();
  await capture(page, testInfo, "intent-doc-actions-compact-switcher");

  await page.goto("/");
  await selectMode(page, "Spec");
  await expect(page.getByTestId("intent-strip")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Open Workbench/i })).toBeVisible();
  await capture(page, testInfo, "chat-workbench-promo");
  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await page.getByRole("button", { name: "Spec actions" }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("Debug Panel")).toHaveCount(0);
  await expect(page.getByTestId("spec-stepper")).toBeVisible();
  await capture(page, testInfo, "spec-doc-actions-stepper");
  await capture(page, testInfo, "spec-stepper-active-doc");

  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await page.getByRole("button", { name: "Clear doc" }).click();
  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await expect(page.getByTestId("spec-stepper")).toHaveCount(0);
  await capture(page, testInfo, "spec-stepper-cleared-context");

  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await page.getByRole("button", { name: "Preview doc" }).click();
  await page.getByRole("button", { name: "Toggle Debug Panel" }).click({ force: true });
  await expect(page.getByTestId("spec-stepper")).toBeVisible();
  await capture(page, testInfo, "spec-stepper-preview-preserved");

  expect(consoleErrors).toEqual([]);
});
