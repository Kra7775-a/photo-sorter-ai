import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { expect, test } from "@playwright/test";
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from "@zip.js/zip.js";

const PHOTO_FIXTURE = fileURLToPath(new URL("../fixtures/photo.jpg", import.meta.url));

/** Four copies of one photo so a 2-item mobile batch emits a non-final ETA. */
async function phoneDumpZip(): Promise<Buffer> {
  const bytes = new Uint8Array(await readFile(PHOTO_FIXTURE));
  const writer = new ZipWriter(new Uint8ArrayWriter());

  for (const index of [0, 1, 2, 3]) {
    await writer.add(`photo-${index}.jpg`, new Uint8ArrayReader(bytes));
  }

  return Buffer.from(await writer.close());
}

test.describe("mobile sorting flow", () => {
  test("adapts to the device, requests wake lock, shows ETA and stays offline", async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "chromium-mobile", "mobile project only");
    test.setTimeout(600_000);

    await page.addInitScript(() => {
      const probe = { requests: [] as string[], releases: 0, eta: [] as string[] };

      Object.defineProperty(navigator, "deviceMemory", { configurable: true, value: 2 });
      Object.defineProperty(navigator, "hardwareConcurrency", { configurable: true, value: 4 });
      Object.defineProperty(navigator, "wakeLock", {
        configurable: true,
        value: {
          request: async (type: string) => {
            probe.requests.push(type);
            return {
              release: async () => {
                probe.releases += 1;
              },
            };
          },
        },
      });

      const observer = new MutationObserver(() => {
        const match = document.body.innerText.match(/about \d+ (?:s|min) left/);
        if (match && probe.eta.at(-1) !== match[0]) {
          probe.eta.push(match[0]);
        }
      });
      observer.observe(document, { childList: true, subtree: true, characterData: true });

      (window as unknown as { mobileProbe: typeof probe }).mobileProbe = probe;
    });

    const apiRequests: string[] = [];
    const appOrigin = new URL(test.info().project.use.baseURL ?? "http://localhost:3000").origin;
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.origin === appOrigin && url.pathname.startsWith("/api/")) {
        apiRequests.push(request.url());
      }
    });

    await page.goto("/app");
    await expect(page.getByText("Model ready — sorting starts immediately")).toBeVisible({
      timeout: 300_000,
    });

    await page.locator('input[accept=".zip,application/zip"]').setInputFiles({
      name: "phone-dump.zip",
      mimeType: "application/zip",
      buffer: await phoneDumpZip(),
    });

    await expect(page.getByRole("link", { name: "Download phone-dump-sorted.zip" })).toBeVisible({
      timeout: 300_000,
    });

    const probe = await page.evaluate(
      () =>
        (
          window as unknown as {
            mobileProbe: { requests: string[]; releases: number; eta: string[] };
          }
        ).mobileProbe,
    );

    expect(probe.requests).toContain("screen");
    expect(probe.releases).toBeGreaterThanOrEqual(1);
    expect(probe.eta.length).toBeGreaterThan(0);
    expect(probe.eta.every((caption) => /^about \d+ (?:s|min) left$/.test(caption))).toBe(true);

    // No horizontal overflow at the mobile viewport after the ETA caption appears.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => window.innerWidth),
    );
    expect(apiRequests).toEqual([]);
  });
});
