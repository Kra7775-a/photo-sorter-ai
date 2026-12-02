/** A local category with an English prompt hint and derived review examples. */
export type CategoryProfile = {
  label: string;
  hint: string;
  exampleIds: string[];
  updatedAt: number;
};

/** A review decision that moved an image from one category to another. */
export type Correction = {
  id: string;
  runId: string;
  source: string;
  archivedName: string;
  from: string;
  to: string;
  at: number;
};

/** Local-only persistence for category profiles and review corrections. */
export type CategoryStore = {
  all(): Promise<CategoryProfile[]>;
  put(profile: CategoryProfile): Promise<void>;
  rename(oldLabel: string, newLabel: string): Promise<void>;
  remove(label: string): Promise<void>;
  record(correction: Correction): Promise<void>;
  addExample(label: string, itemId: string): Promise<void>;
  corrections(): Promise<Correction[]>;
  deleteCorrections(runId: string): Promise<void>;
  close(): void;
};
