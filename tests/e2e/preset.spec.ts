import { expect, test, type Page } from "@playwright/test";

const LABELS = ["people", "food", "animals", "nature", "architecture", "art", "transport"];

const HINTS = [
  "portraits of people, faces",
  "plated meals and dishes",
  "pets and wildlife, birds, insects",
  "landscapes, mountains, forests, water, flowers",
  "buildings, city streets, bridges, landmarks",
  "sculptures, paintings, drawings, handmade objects",
  "cars, trains, boats, bicycles",
];

function watchApiAndConsole(page: Page) {
  const apiRequests: string[] = [];
  const consoleErrors: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    // Hugging Face also serves /api/...; only the app origin counts here.
    if (url.origin === "http://localhost:3000" && url.pathname.startsWith("/api/")) {
      apiRequests.push(request.url());
    }
  });
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  return { apiRequests, consoleErrors };
}

test.describe("photo-archive preset", () => {
  test("a guest applies the preset locally after cancelling once", async ({ page }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");

    const { apiRequests, consoleErrors } = watchApiAndConsole(page);

    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await page.getByText("Advanced: edit labels as text").click();
    const labels = page.getByRole("textbox", { name: "Categories — one per line" });
    await expect(labels).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Hint for nature" })).toBeVisible();
    const initialLabels = await labels.inputValue();
    const initialHint = await page.getByRole("textbox", { name: "Hint for nature" }).inputValue();

    const open = page.getByRole("button", { name: "Use photo-archive preset" });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Replace categories?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(labels).toHaveValue(initialLabels);
    await expect(page.getByRole("textbox", { name: "Hint for nature" })).toHaveValue(initialHint);

    await open.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(labels).toHaveValue(LABELS.join("\n"));
    for (const [index, label] of LABELS.entries()) {
      await expect(page.getByRole("textbox", { name: `Hint for ${label}` })).toHaveValue(
        HINTS[index] ?? "",
      );
    }

    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
