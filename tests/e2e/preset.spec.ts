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

const DOCUMENT_LABELS = ["documents", "screenshots", "receipts", "handwritten", "photographs"];

const DOCUMENT_HINTS = [
  "scanned paper, certificates, forms with printed text",
  "computer screen captures with interface",
  "receipts, invoices and tickets with numbers",
  "handwritten notes and letters",
  "camera photos of people, animals, objects and scenes",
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

type SavedPreset = { id: string; name: string; labels: string[]; hints: string[] };
type LearningState = { exampleIds: string[]; corrections: number };

function readPresets(page: Page): Promise<SavedPreset[]> {
  return page.evaluate(() => JSON.parse(localStorage.getItem("photo-sorter-presets") ?? "[]"));
}

function readStoredHint(page: Page, label: string): Promise<string | undefined> {
  return page.evaluate(
    (label) =>
      new Promise<string | undefined>((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync", 6);
        request.onerror = () => reject(request.error ?? new Error("open failed"));
        request.onsuccess = () => {
          const db = request.result;
          const get = db.transaction("categories", "readonly").objectStore("categories").get(label);
          get.onsuccess = () => {
            resolve((get.result as { hint?: string } | undefined)?.hint);
            db.close();
          };
          get.onerror = () => {
            db.close();
            reject(get.error ?? new Error("read failed"));
          };
        };
      }),
    label,
  );
}

/** Seeds one learned example and one correction so applying a preset can be checked. */
async function seedLearning(page: Page, label: string, exampleId: string): Promise<void> {
  await page.evaluate(
    ({ label, exampleId }) =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync", 6);
        request.onerror = () => reject(request.error ?? new Error("open failed"));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(["categories", "corrections"], "readwrite");
          const categories = tx.objectStore("categories");
          const get = categories.get(label);
          get.onsuccess = () => {
            const profile = get.result as { hint?: string; exampleIds?: string[] } | undefined;
            categories.put({
              label,
              hint: profile?.hint ?? "",
              exampleIds: [...(profile?.exampleIds ?? []), exampleId],
              updatedAt: Date.now(),
            });
          };
          tx.objectStore("corrections").put({
            id: "preset-test-correction",
            runId: "preset-test-run",
            source: "photo.jpg",
            archivedName: "review/photo.jpg",
            from: "people",
            to: label,
            at: Date.now(),
          });
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error ?? new Error("seed failed"));
          };
        };
      }),
    { label, exampleId },
  );
}

function readLearning(page: Page, label: string): Promise<LearningState> {
  return page.evaluate(
    (label) =>
      new Promise<LearningState>((resolve, reject) => {
        const request = indexedDB.open("photo-sorter-sync", 6);
        request.onerror = () => reject(request.error ?? new Error("open failed"));
        request.onsuccess = () => {
          const db = request.result;
          const tx = db.transaction(["categories", "corrections"], "readonly");
          const profile = tx.objectStore("categories").get(label);
          const corrections = tx.objectStore("corrections").count();
          tx.oncomplete = () => {
            const found = profile.result as { exampleIds?: string[] } | undefined;
            resolve({ exampleIds: found?.exampleIds ?? [], corrections: corrections.result });
            db.close();
          };
          tx.onerror = () => {
            db.close();
            reject(tx.error ?? new Error("read failed"));
          };
        };
      }),
    label,
  );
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

    const open = page.getByRole("button", { name: "Use preset…" });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Replace categories?" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "Photo archive" })).toBeChecked();
    await expect(dialog.getByRole("radio", { name: "Documents & scans" })).not.toBeChecked();
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(labels).toHaveValue(initialLabels);
    await expect(page.getByRole("textbox", { name: "Hint for nature" })).toHaveValue(initialHint);

    await open.click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole("radio", { name: "Photo archive" }).check();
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

test.describe("documents preset", () => {
  test("a guest applies documents & scans, keeps learning, then photo archive still works", async ({
    page,
  }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");

    const { apiRequests, consoleErrors } = watchApiAndConsole(page);
    const exampleId = "documents-learned-example";

    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Hint for people" })).toBeVisible();
    await page.getByText("Advanced: edit labels as text").click();
    const labels = page.getByRole("textbox", { name: "Categories — one per line" });
    await expect(labels).toBeVisible();

    // Seed one learned example so applying the preset can be checked.
    await seedLearning(page, "documents", exampleId);

    const open = page.getByRole("button", { name: "Use preset…" });
    await open.click();
    const dialog = page.getByRole("dialog", { name: "Replace categories?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("radio", { name: "Documents & scans" }).check();
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(dialog).toBeHidden();

    await expect(labels).toHaveValue(DOCUMENT_LABELS.join("\n"));
    for (const [index, label] of DOCUMENT_LABELS.entries()) {
      await expect(page.getByRole("textbox", { name: `Hint for ${label}` })).toHaveValue(
        DOCUMENT_HINTS[index] ?? "",
      );
    }
    // Learned examples survive the preset write; corrections are never deleted.
    await expect
      .poll(() => readLearning(page, "documents"))
      .toEqual({
        exampleIds: [exampleId],
        corrections: 1,
      });

    // The photo-archive preset still works after the documents set.
    await open.click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("radio", { name: "Photo archive" })).toBeChecked();
    await dialog.getByRole("button", { name: "Confirm" }).click();
    await expect(labels).toHaveValue(LABELS.join("\n"));
    await expect(page.getByRole("textbox", { name: "Hint for nature" })).toHaveValue(
      HINTS[3] ?? "",
    );

    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});

test.describe("custom presets", () => {
  test("a guest saves, reloads, applies and deletes a named preset locally", async ({ page }) => {
    test.skip(test.info().project.name !== "chromium-desktop", "desktop project only");

    const { apiRequests, consoleErrors } = watchApiAndConsole(page);
    const labels = ["documents", "receipts", "screenshots"];
    const exampleId = "preset-learned-example";

    await page.goto("/app");
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Hint for people" })).toBeVisible();

    // Edit the label set and one hint, then wait for the local hint write to land.
    await page.getByText("Advanced: edit labels as text").click();
    const editor = page.getByRole("textbox", { name: "Categories — one per line" });
    await editor.fill(labels.join("\n"));
    await editor.press("Tab");
    const documentsHint = page.getByRole("textbox", { name: "Hint for documents" });
    await documentsHint.fill("scanned pages");
    await documentsHint.press("Tab");
    await expect.poll(() => readStoredHint(page, "documents")).toBe("scanned pages");

    // Learning stays in IndexedDB; presets only capture labels and hints.
    await seedLearning(page, "documents", exampleId);

    await page.getByRole("button", { name: "Save current as preset" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Save current as preset" });
    await expect(saveDialog).toBeVisible();
    await saveDialog.getByRole("textbox", { name: "Preset name" }).fill("Documents set");
    await saveDialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(saveDialog).toBeHidden();

    await expect(page.getByText("Saved presets:")).toBeVisible();
    const chip = page.getByRole("button", { name: "Apply preset Documents set" });
    await expect(chip).toBeVisible();
    const stored = await readPresets(page);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.name).toBe("Documents set");
    expect(stored[0]?.labels).toEqual(labels);
    expect(stored[0]?.hints).toEqual(["scanned pages", "", ""]);

    // Reload proves the preset came from localStorage, not component memory.
    await page.reload();
    await expect(page.getByRole("link", { name: "AI Photo Sorter" })).toBeVisible();
    await expect(chip).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Hint for documents" })).toHaveValue(
      "scanned pages",
    );

    // Change labels away from the saved set before applying it again.
    await page.getByText("Advanced: edit labels as text").click();
    const changedEditor = page.getByRole("textbox", { name: "Categories — one per line" });
    await changedEditor.fill("nature\npeople");
    await changedEditor.press("Tab");
    await expect(page.getByRole("textbox", { name: "Hint for nature" })).toBeVisible();

    await chip.click();
    const applyDialog = page.getByRole("dialog", { name: "Apply preset Documents set?" });
    await expect(applyDialog).toBeVisible();
    await applyDialog.getByRole("button", { name: "Confirm", exact: true }).click();
    await expect(applyDialog).toBeHidden();

    await expect(page.getByRole("textbox", { name: "Hint for documents" })).toHaveValue(
      "scanned pages",
    );
    await expect(page.getByRole("textbox", { name: "Hint for receipts" })).toHaveValue("");
    if (!(await changedEditor.isVisible())) {
      await page.getByText("Advanced: edit labels as text").click();
    }
    await expect(changedEditor).toHaveValue(labels.join("\n"));
    await expect
      .poll(() => readLearning(page, "documents"))
      .toEqual({
        exampleIds: [exampleId],
        corrections: 1,
      });

    // Cancel leaves the preset alone; Confirm removes only the saved entry.
    const deleteChip = page.getByRole("button", { name: "Delete preset Documents set" });
    await deleteChip.click();
    const deleteDialog = page.getByRole("dialog", { name: "Delete preset Documents set?" });
    await expect(deleteDialog).toBeVisible();
    await deleteDialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(deleteDialog).toBeHidden();
    await expect(chip).toBeVisible();

    await deleteChip.click();
    await page
      .getByRole("dialog", { name: "Delete preset Documents set?" })
      .getByRole("button", { name: "Confirm", exact: true })
      .click();
    await expect(chip).toHaveCount(0);
    await expect(page.getByText("Saved presets:")).toHaveCount(0);
    expect(await readPresets(page)).toEqual([]);
    await expect
      .poll(() => readLearning(page, "documents"))
      .toEqual({
        exampleIds: [exampleId],
        corrections: 1,
      });

    expect(apiRequests).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
