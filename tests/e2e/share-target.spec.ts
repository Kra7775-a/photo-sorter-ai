import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const DIST = resolve(ROOT, "dist");
const PHOTO_FIXTURE = resolve(ROOT, "tests/fixtures/photo.jpg");
const PORT = 3107;
const BASE = `http://localhost:${PORT}`;
const MODEL_TIMEOUT = 300_000;

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
};

/** Static dist host with an SPA fallback, so /app and the share redirect work. */
function serveDist(): Server {
  return createServer((request, response) => {
    const pathname = new URL(request.url ?? "/", BASE).pathname;
    const candidate = resolve(DIST, `.${pathname}`);
    const file = candidate.startsWith(`${DIST}${sep}`) ? candidate : DIST;

    void (async () => {
      try {
        const info = await stat(file).catch(() => null);
        const target = info?.isFile() === true ? file : resolve(DIST, "index.html");
        const body = await readFile(target);
        response.writeHead(200, {
          "content-type": MIME[extname(target)] ?? "application/octet-stream",
          "service-worker-allowed": "/",
        });
        response.end(body);
      } catch {
        response.writeHead(404);
        response.end("not found");
      }
    })();
  });
}

let server: Server | undefined;

test.beforeAll(async () => {
  if (test.info().project.name !== "chromium-desktop") {
    return;
  }
  execFileSync("bun", ["run", "build"], { cwd: ROOT, stdio: "pipe" });
  server = serveDist();
  await new Promise<void>((done) => {
    server?.listen(PORT, "127.0.0.1", done);
  });
});

test.afterAll(async () => {
  const running = server;
  if (running === undefined) {
    return;
  }
  await new Promise<void>((done, fail) => {
    running.close((error) => {
      if (error) {
        fail(error);
        return;
      }
      done();
    });
  });
});

test("a shared photo reaches the built sorter with no /api requests", async ({ browser }) => {
  test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");
  test.setTimeout(MODEL_TIMEOUT);

  const context = await browser.newContext({ baseURL: BASE });
  const page = await context.newPage();
  const apiRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === BASE && url.pathname.startsWith("/api/")) {
      apiRequests.push(request.url());
    }
  });

  try {
    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();

    // The first load installs the SW; a reload puts the page under its control.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);

    const bytes = Array.from(await readFile(PHOTO_FIXTURE));
    const posted = await page.evaluate(async (image) => {
      const form = new FormData();
      form.append(
        "photos",
        new File([new Uint8Array(image)], "shared.jpg", { type: "image/jpeg" }),
        "shared.jpg",
      );
      const response = await fetch("/share", { method: "POST", body: form });
      return { redirected: response.redirected, url: response.url };
    }, bytes);

    expect(posted.redirected).toBe(true);
    expect(posted.url).toBe(`${BASE}/app?share=1`);

    await page.goto(posted.url);
    await expect(page).toHaveURL(/\/app$/);
    const item = page.locator("ul li").filter({ hasText: "shared.jpg" });
    await expect(item).toBeVisible({ timeout: MODEL_TIMEOUT });
    expect(apiRequests).toEqual([]);

    // The inbox was consumed: revisiting with the marker imports nothing.
    await page.goto(`${BASE}/app?share=1`);
    await expect(page.getByText("No shared photos found.")).toBeVisible();
    await expect(page.locator("ul li").filter({ hasText: "shared.jpg" })).toHaveCount(0);
    expect(apiRequests).toEqual([]);
  } finally {
    await context.close();
  }
});

test("the built app sorts offline once the model is cached", async ({ browser }) => {
  test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");
  test.setTimeout(600_000);

  const context = await browser.newContext({ baseURL: BASE });
  const page = await context.newPage();

  try {
    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
      .toBe(true);

    // One online sort warms the model, the wasm runtime and the lazy ZIP chunk.
    await page
      .locator('input[accept=".zip,application/zip"]')
      .setInputFiles(resolve(ROOT, "tests/fixtures/portrait.zip"));
    await expect(page.getByRole("link", { name: /^Download / }).first()).toBeVisible({
      timeout: MODEL_TIMEOUT,
    });

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();

    await page
      .locator('input[accept=".zip,application/zip"]')
      .setInputFiles(resolve(ROOT, "tests/fixtures/portrait.zip"));
    await expect(page.getByRole("link", { name: /^Download / }).first()).toBeVisible({
      timeout: MODEL_TIMEOUT,
    });
  } finally {
    await context.setOffline(false);
    await context.close();
  }
});
