import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { expect, test, type Page, type Request } from "@playwright/test";

const PHOTO_FIXTURE = fileURLToPath(new URL("../fixtures/photo.jpg", import.meta.url));
const MODEL_TIMEOUT = 300_000;

async function openAdvanced(page: Page): Promise<void> {
  await page.getByText("Advanced: edit labels as text").click();
}

async function dropPhoto(page: Page, name: string, bytes: Uint8Array): Promise<void> {
  const dataTransfer = await page.evaluateHandle(
    ({ name, bytes }) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(bytes)], name, { type: "image/jpeg" }));

      return transfer;
    },
    { name, bytes: Array.from(bytes) },
  );
  const zone = page.locator('[data-testid="source-drop-zone"]');

  await zone.dispatchEvent("dragenter", { dataTransfer });
  await zone.dispatchEvent("dragover", { dataTransfer });
  await zone.dispatchEvent("drop", { dataTransfer });
}

test.describe("individual photo flow", () => {
  test.describe.configure({ mode: "serial" });

  // One context for both model tests: the browser keeps the downloaded weights,
  // so the second classification starts warm instead of fetching them again.
  let warmPage: Page;

  test.beforeAll(async ({ browser }, testInfo) => {
    const settings = testInfo.project.use;
    const context = await browser.newContext({
      baseURL: settings.baseURL,
      viewport: settings.viewport,
      screen: settings.screen,
      deviceScaleFactor: settings.deviceScaleFactor,
      isMobile: settings.isMobile,
      hasTouch: settings.hasTouch,
      colorScheme: settings.colorScheme,
      userAgent: settings.userAgent,
      locale: settings.locale,
    });
    warmPage = await context.newPage();
  });

  test.afterAll(async () => {
    await warmPage.context().close();
  });

  test("a fresh /app page with sync off makes no /api requests", async ({ page }) => {
    const apiRequests: string[] = [];
    // Hugging Face also serves /api/... paths; only the app origin counts.
    const appOrigin = new URL(test.info().project.use.baseURL ?? "http://localhost:3000").origin;
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin === appOrigin && url.pathname.startsWith("/api/")) {
        apiRequests.push(request.url());
      }
    });

    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Sign in", exact: true })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Sync metadata" })).toHaveCount(0);

    expect(apiRequests).toEqual([]);
  });

  test("uploading one photo shows a list item with score chips", async () => {
    test.setTimeout(MODEL_TIMEOUT);

    await warmPage.goto("/app");
    await warmPage.locator('input[accept="image/*"]').setInputFiles(PHOTO_FIXTURE);

    const item = warmPage.locator("ul li").filter({ hasText: "photo.jpg" });
    await expect(item).toBeVisible({ timeout: MODEL_TIMEOUT });
    await expect(item.locator("span").filter({ hasText: /· \d+%$/ })).toHaveCount(3);
    await expect(item.getByText(/\d+ ms/)).toBeVisible();
  });

  test("dropping one photo shows it in the results with no /api requests", async () => {
    test.setTimeout(MODEL_TIMEOUT);

    const apiRequests: string[] = [];
    // Hugging Face also serves /api/... paths; only the app origin counts.
    const appOrigin = new URL(test.info().project.use.baseURL ?? "http://localhost:3000").origin;
    const trackApiRequests = (request: Request): void => {
      const url = new URL(request.url());
      if (url.origin === appOrigin && url.pathname.startsWith("/api/")) {
        apiRequests.push(request.url());
      }
    };
    warmPage.on("request", trackApiRequests);

    await warmPage.goto("/app");
    await dropPhoto(warmPage, "dropped.jpg", await readFile(PHOTO_FIXTURE));

    const item = warmPage.locator("ul li").filter({ hasText: "dropped.jpg" });
    await expect(item).toBeVisible({ timeout: MODEL_TIMEOUT });
    expect(apiRequests).toEqual([]);
    warmPage.off("request", trackApiRequests);
  });

  test("both file inputs stay disabled while a photo is processing", async () => {
    test.setTimeout(MODEL_TIMEOUT);

    await warmPage.goto("/app");
    const photos = warmPage.locator('input[accept="image/*"]');
    const archive = warmPage.locator('input[accept=".zip,application/zip"]');
    await expect(photos).toBeEnabled();
    await expect(archive).toBeEnabled();

    await photos.setInputFiles(PHOTO_FIXTURE);

    await expect(photos).toBeDisabled();
    await expect(archive).toBeDisabled();
    await expect(warmPage.locator("ul li").filter({ hasText: "photo.jpg" })).toBeVisible({
      timeout: MODEL_TIMEOUT,
    });
    await expect(photos).toBeEnabled();
    await expect(archive).toBeEnabled();
  });

  test("CTA intent prefetches the model and the guest makes no /api requests", async ({ page }) => {
    test.setTimeout(MODEL_TIMEOUT);

    // A fresh page matters here: warmPage's context already cached the model,
    // so its hover could not prove that downloads start only on user intent.
    const apiRequests: string[] = [];
    const modelRequests: string[] = [];
    const appOrigin = new URL(test.info().project.use.baseURL ?? "http://localhost:3000").origin;
    const trackRequests = (request: Request): void => {
      const url = new URL(request.url());
      if (url.origin === appOrigin && url.pathname.startsWith("/api/")) {
        apiRequests.push(request.url());
      }
      if (url.hostname.endsWith("huggingface.co")) {
        modelRequests.push(request.url());
      }
    };
    page.on("request", trackRequests);

    await page.goto("/");
    // Plain landing load: no model download and no guest API traffic yet.
    expect(apiRequests).toEqual([]);
    expect(modelRequests).toEqual([]);

    const cta = page.getByRole("link", { name: "Try without account" });
    // RED check: with this hover temporarily removed, the poll below fails with 0 model requests.
    await cta.hover();
    await expect.poll(() => modelRequests.length, { timeout: 60_000 }).toBeGreaterThan(0);

    await cta.click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByText("Model ready — sorting starts immediately")).toBeVisible({
      timeout: MODEL_TIMEOUT,
    });

    // Hugging Face model requests are allowed; guest /api requests are not.
    expect(apiRequests).toEqual([]);
    page.off("request", trackRequests);
  });

  test("the landing CTA opens the sorter without an account", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Photos stay on your device" })).toBeVisible();

    await page.getByRole("link", { name: "Try without account" }).click();
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await openAdvanced(page);
    await expect(page.getByRole("textbox", { name: /Categories/ })).toBeVisible();
  });

  test("the sign-in page lets a guest continue without an account", async ({ page }) => {
    await page.goto("/sign-in");
    await expect(page.getByRole("heading", { name: "Sign in", level: 1 })).toBeVisible();

    await page.getByRole("link", { name: "Continue as guest" }).click();
    await expect(page).toHaveURL(/\/app$/);
    await openAdvanced(page);
    await expect(page.getByRole("textbox", { name: /Categories/ })).toBeVisible();
  });

  test("a deep link to /app loads the sorter directly", async ({ page }) => {
    const apiRequests: string[] = [];
    // Hugging Face also serves /api/... paths; only the app origin counts.
    const appOrigin = new URL(test.info().project.use.baseURL ?? "http://localhost:3000").origin;
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin === appOrigin && url.pathname.startsWith("/api/")) {
        apiRequests.push(request.url());
      }
    });

    await page.goto("/app");
    await expect(page).toHaveURL(/\/app$/);
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await openAdvanced(page);
    await expect(page.getByRole("textbox", { name: /Categories/ })).toHaveValue(
      "people\nfood\nanimals\nnature\ndocuments\nscreenshots\ntransport",
    );
    expect(apiRequests).toEqual([]);
  });

  test("public pages are reachable from navigation and show their headings", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Photos stay on your device" })).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Public navigation" });
    await nav.getByRole("link", { name: "Privacy" }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole("heading", { name: "Privacy", level: 1 })).toBeVisible();

    await nav.getByRole("link", { name: "Help" }).click();
    await expect(page).toHaveURL(/\/help$/);
    await expect(page.getByRole("heading", { name: "Help", level: 1 })).toBeVisible();

    // About has no link in the current public header, so it is a direct link.
    await page.goto("/about");
    await expect(page).toHaveURL(/\/about$/);
    await expect(page.getByRole("heading", { name: "About", level: 1 })).toBeVisible();
  });
});
