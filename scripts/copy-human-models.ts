import { copyFile, mkdir, readdir, stat } from "node:fs/promises";
import { join } from "node:path";

/**
 * Human ships its face models inside the npm package, but the app serves them
 * from `static/models/human/` at runtime (the PWA precache ignores that folder).
 * Copies only files that are missing or changed, so `prepare` stays cheap on
 * repeated installs.
 */
const SOURCE = "node_modules/@vladmandic/human/models";
const TARGET = "static/models/human";

async function sizeOf(path: string): Promise<number | null> {
  try {
    const stats = await stat(path);

    return stats.size;
  } catch {
    return null;
  }
}

async function copyTree(source: string, target: string): Promise<number> {
  await mkdir(target, { recursive: true });

  let copied = 0;

  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name);
    const to = join(target, entry.name);

    if (entry.isDirectory()) {
      copied += await copyTree(from, to);
      continue;
    }

    const sourceSize = await sizeOf(from);
    const targetSize = await sizeOf(to);

    if (sourceSize !== null && sourceSize === targetSize) {
      continue;
    }

    await copyFile(from, to);
    copied += 1;
  }

  return copied;
}

const copied = await copyTree(SOURCE, TARGET);

console.log(`Human models: ${copied} file(s) copied to ${TARGET}`);
