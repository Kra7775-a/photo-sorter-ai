import { loadInsights, type CorrectionInsight } from "../categories/insights";
import type { openCategoryStore } from "../categories/store";

export type InsightsState = {
  readonly current: CorrectionInsight[];
  refresh(): Promise<void>;
};

/** Local correction insights; a failed read keeps the previous list. */
export function createInsightsState(
  openStore: typeof openCategoryStore,
  isStopped: () => boolean,
  emit: () => void,
): InsightsState {
  let insights: CorrectionInsight[] = [];

  return {
    get current() {
      return insights;
    },
    async refresh() {
      try {
        insights = await loadInsights(openStore);
      } catch {
        return;
      }

      if (!isStopped()) {
        emit();
      }
    },
  };
}
