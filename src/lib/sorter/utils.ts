export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function percentOf(done: number | undefined, total: number | undefined): number {
  if (done === undefined || total === undefined || total <= 0) {
    return 0;
  }

  return Math.min(100, Math.round((done / total) * 100));
}
