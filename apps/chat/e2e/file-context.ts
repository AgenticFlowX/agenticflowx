import { type Page, expect } from "@playwright/test";

export async function openMarkdownFile(page: Page) {
  const debug = page.getByRole("button", { name: "Toggle Debug Panel" });
  await debug.click();
  await page.getByRole("button", { name: "Markdown file", exact: true }).click();
  await debug.click();
  const chip = page.getByRole("switch", { name: "design.md" });
  await expect(chip).toBeVisible();
  return chip;
}
