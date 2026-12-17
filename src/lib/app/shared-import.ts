import { clearSharedFiles, readSharedFiles } from "./share";
import { messageOf } from "./types";
import type { SharedFileDeps } from "./types";

export type ErrorState = { record: string | null };

/**
 * Import the share inbox once and discard it, returning the imported count.
 * An empty inbox is a no-op; failures reach the controller's error state.
 */
export async function consumeSharedInbox(
  deps: SharedFileDeps,
  errors: ErrorState,
  importFiles: (files: readonly File[]) => Promise<void>,
  emit: () => void,
): Promise<number> {
  const fail = (error: unknown): void => {
    errors.record = messageOf(error);
    emit();
  };

  let files: File[];
  try {
    files = await (deps.readSharedFiles ?? readSharedFiles)();
  } catch (error) {
    fail(error);
    return 0;
  }

  if (files.length === 0) {
    return 0;
  }

  try {
    await importFiles(files);
  } catch (error) {
    fail(error);
    return 0;
  }

  try {
    await (deps.clearSharedFiles ?? clearSharedFiles)();
  } catch (error) {
    fail(error);
  }

  return files.length;
}
