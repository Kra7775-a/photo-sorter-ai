import {
  BlobReader,
  BlobWriter,
  TextReader,
  TextWriter,
  ZipReader,
  ZipWriter,
  type Entry,
} from "@zip.js/zip.js";

const readers: ZipReader<Blob>[] = [];

/** Closes every reader opened by the helpers below. */
export async function closeReaders(): Promise<void> {
  for (const reader of readers.splice(0)) {
    await reader.close();
  }
}

export async function makeArchive(files: Array<{ name: string; data: string }>): Promise<File> {
  const writer = new ZipWriter<Blob>(new BlobWriter("application/zip"), { useWebWorkers: false });

  for (const file of files) {
    await writer.add(file.name, new TextReader(file.data), { level: 0, useWebWorkers: false });
  }

  const blob = await writer.close();

  return new File([blob], "photos.zip", { type: "application/zip" });
}

/** Flips one byte inside a stored entry so its CRC no longer matches. */
export async function corruptData(file: File, needle: string): Promise<File> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const marker = new TextEncoder().encode(needle);
  const at = bytes.findIndex((_, index) =>
    marker.every((value, offset) => bytes[index + offset] === value),
  );

  if (at === -1) {
    throw new Error(`Marker ${needle} not found`);
  }

  bytes[at] ^= 0xff;

  return new File([bytes], file.name, { type: file.type });
}

export async function readArchive(blob: Blob): Promise<{ entries: Entry[]; names: string[] }> {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });

  readers.push(reader);

  const entries = await reader.getEntries();

  return { entries, names: entries.map((entry) => entry.filename).sort() };
}

export async function orderedEntryNames(blob: Blob): Promise<string[]> {
  const reader = new ZipReader(new BlobReader(blob), { useWebWorkers: false });

  readers.push(reader);

  const entries = await reader.getEntries();

  return entries.map((entry) => entry.filename);
}

export async function readText(entries: Entry[], name: string): Promise<string> {
  const entry = entries.find((candidate) => candidate.filename === name);

  if (!entry || entry.directory) {
    throw new Error(`File entry ${name} not found`);
  }

  return entry.getData(new TextWriter());
}

export async function rejectionMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }

  throw new Error("Expected the promise to reject");
}
