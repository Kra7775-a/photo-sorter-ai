import { describe, expect, mock, test } from "bun:test";

import { loadInsights, summarizeCorrections } from "./insights";
import type { CategoryStore, Correction } from "./types";

const correction = (id: string, from: string, to: string): Correction => ({
  id,
  runId: "run-1",
  source: `${id}.jpg`,
  archivedName: `review/${id}.jpg`,
  from,
  to,
  at: 1,
});

describe("summarizeCorrections", () => {
  test("ranks confusions by count and keeps only the top three", () => {
    const summary = summarizeCorrections([
      correction("1", "people", "food"),
      correction("2", "nature", "food"),
      correction("3", "people", "food"),
      correction("4", "food", "people"),
      correction("5", "nature", "food"),
      correction("6", "nature", "food"),
      correction("7", "animals", "nature"),
    ]);

    expect(summary.map(({ from, to, count }) => [from, to, count])).toEqual([
      ["nature", "food", 3],
      ["people", "food", 2],
      ["animals", "nature", 1],
    ]);
  });

  test("breaks count ties deterministically by source and target label", () => {
    const summary = summarizeCorrections([
      correction("1", "nature", "people"),
      correction("2", "food", "people"),
    ]);

    expect(summary.map(({ from, to }) => [from, to])).toEqual([
      ["food", "people"],
      ["nature", "people"],
    ]);
  });

  test("suggests a hint for the target label only", () => {
    const [insight] = summarizeCorrections([correction("1", "people", "food")]);

    expect(insight.suggestion).toBe(
      "food: photos suggested as people were moved here — add a hint describing what belongs here",
    );
    expect(insight.suggestion.startsWith("people:")).toBe(false);
  });

  test("ignores corrections that keep the same category", () => {
    expect(summarizeCorrections([correction("1", "food", "food")])).toEqual([]);
  });

  test("an empty correction list has no insights", () => {
    expect(summarizeCorrections([])).toEqual([]);
  });
});

describe("loadInsights", () => {
  test("summarizes corrections and closes a short-lived store", async () => {
    const close = mock(() => undefined);
    const open = mock(
      async () =>
        ({
          corrections: async () => [correction("1", "people", "food")],
          close,
        }) as unknown as CategoryStore,
    );

    expect(await loadInsights(open)).toEqual(
      summarizeCorrections([correction("1", "people", "food")]),
    );
    expect(close).toHaveBeenCalledTimes(1);
  });

  test("closes the store even when reading corrections fails", async () => {
    const close = mock(() => undefined);
    const open = mock(
      async () =>
        ({
          corrections: async () => {
            throw new Error("database unavailable");
          },
          close,
        }) as unknown as CategoryStore,
    );

    let message = "";
    try {
      await loadInsights(open);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toBe("database unavailable");
    expect(close).toHaveBeenCalledTimes(1);
  });
});
