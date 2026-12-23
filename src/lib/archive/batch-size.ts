const DEFAULT_BATCH_SIZE = 8;
const MIN_BATCH_SIZE = 1;
const MAX_BATCH_SIZE = 64;
const MIN_DEVICE_BATCH_SIZE = 2;
const MAX_DEVICE_BATCH_SIZE = 8;

export type DeviceHints = {
  deviceMemory?: number;
  hardwareConcurrency?: number;
};

function clampBatchSize(size: number): number {
  return Math.min(MAX_BATCH_SIZE, Math.max(MIN_BATCH_SIZE, size));
}

function isPositiveFinite(value: number | undefined): value is number {
  return value !== undefined && Number.isFinite(value) && value > 0;
}

/** Returns the explicit size only when it is an integer string in 1..64. */
function explicitBatchSize(raw: string | undefined): number | undefined {
  if (raw === undefined || !/^\d+$/.test(raw)) {
    return undefined;
  }

  const size = Number(raw);
  return size >= MIN_BATCH_SIZE && size <= MAX_BATCH_SIZE ? size : undefined;
}

/** Accepts only integer strings in 1..64; anything else falls back to 8. */
export function parseBatchSize(raw: string | undefined): number {
  return explicitBatchSize(raw) ?? DEFAULT_BATCH_SIZE;
}

/**
 * Picks the batch size: a valid `VITE_BATCH_SIZE` wins, otherwise the device
 * hints decide, otherwise 8. Memory is the primary hint; cores can lower a
 * memory-derived result. Unknown hints keep the default.
 */
export function chooseBatchSize(
  env: Record<string, string | undefined> | undefined,
  hints: DeviceHints,
): number {
  const explicit = explicitBatchSize(env?.VITE_BATCH_SIZE);

  if (explicit !== undefined) {
    return clampBatchSize(explicit);
  }

  if (!isPositiveFinite(hints.deviceMemory)) {
    return DEFAULT_BATCH_SIZE;
  }

  let size = Math.min(
    MAX_DEVICE_BATCH_SIZE,
    Math.max(MIN_DEVICE_BATCH_SIZE, Math.floor(hints.deviceMemory)),
  );

  if (isPositiveFinite(hints.hardwareConcurrency)) {
    size = Math.min(
      size,
      Math.max(MIN_DEVICE_BATCH_SIZE, Math.floor(hints.hardwareConcurrency / 2)),
    );
  }

  return clampBatchSize(size);
}
