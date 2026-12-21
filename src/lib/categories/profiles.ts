import type { CategoryProfile } from "./types";

/** A preset's label list and one aligned English hint per label. */
export type CategoryProfileSet = {
  readonly labels: readonly string[];
  readonly hints: readonly string[];
};

/** The photo-archive category set measured in the 2026-12-02 spike. */
export const PHOTO_ARCHIVE_PROFILE: CategoryProfileSet = {
  labels: ["people", "food", "animals", "nature", "architecture", "art", "transport"],
  hints: [
    "portraits of people, faces",
    "plated meals and dishes",
    "pets and wildlife, birds, insects",
    "landscapes, mountains, forests, water, flowers",
    "buildings, city streets, bridges, landmarks",
    "sculptures, paintings, drawings, handmade objects",
    "cars, trains, boats, bicycles",
  ],
};

/** The document-scan category set for scanned paper, screens and receipts. */
export const DOCUMENT_SCAN_PROFILE: CategoryProfileSet = {
  labels: ["documents", "screenshots", "receipts", "handwritten", "photographs"],
  hints: [
    "scanned paper, certificates, forms with printed text",
    "computer screen captures with interface",
    "receipts, invoices and tickets with numbers",
    "handwritten notes and letters",
    "camera photos of people, animals, objects and scenes",
  ],
};

/** Builds one profile per preset label, keeping learned data for labels that remain. */
export function profilesForPreset(
  set: CategoryProfileSet,
  existing: readonly CategoryProfile[],
  now: number,
): CategoryProfile[] {
  const byLabel = new Map(existing.map((profile) => [profile.label, profile]));

  return set.labels.map((label, index) => {
    const saved = byLabel.get(label);

    return {
      label,
      hint: set.hints[index] ?? "",
      exampleIds: saved?.exampleIds ?? [],
      updatedAt: saved?.updatedAt ?? now,
    };
  });
}
