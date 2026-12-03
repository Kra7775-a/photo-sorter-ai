<script lang="ts">
  import type { ReviewCluster } from "../review/cluster";
  import type { ReviewItem } from "../review/types";
  import ReviewRow from "./ReviewRow.svelte";

  type Props = {
    cluster: ReviewCluster;
    previews: Record<string, string>;
    expandedId: string | null;
    categories: string[];
    onToggle: (id: string) => void;
    onCategory: (id: string, category: string | null) => void;
    onAssignAll: (items: ReviewItem[], category: string) => void;
  };

  let { cluster, previews, expandedId, categories, onToggle, onCategory, onAssignAll }: Props =
    $props();

  const countLabel = $derived(
    cluster.items.length === 1 ? "1 photo" : `${cluster.items.length} similar photos`,
  );
  const categorySelect =
    "h-11 rounded-md border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

  function assignAll(event: Event & { currentTarget: HTMLSelectElement }): void {
    const select = event.currentTarget;
    const category = select.value;

    if (category !== "") {
      onAssignAll(cluster.items, category);
    }
    select.value = "";
  }
</script>

<section class="border-t border-line">
  <div class="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
    <span class="text-sm font-medium text-ink">{countLabel}</span>
    <span class="text-xs text-ink-muted tabular-nums">Cluster {cluster.id}</span>
    <label class="sr-only" for={`assign-${cluster.id}`}>Assign all to…</label>
    <select id={`assign-${cluster.id}`} class={categorySelect} value="" onchange={assignAll}>
      <option value="">Assign all to…</option>
      {#each categories as category (category)}
        <option value={category}>{category}</option>
      {/each}
    </select>
  </div>
  <ul class="grid grid-cols-2 gap-3 px-4 pb-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-4">
    {#each cluster.items as item (item.id)}
      <ReviewRow
        {item}
        preview={previews[item.id]}
        expanded={expandedId === item.id}
        {categories}
        onToggle={() => onToggle(item.id)}
        onCategory={(category) => onCategory(item.id, category)}
      />
    {/each}
  </ul>
</section>
