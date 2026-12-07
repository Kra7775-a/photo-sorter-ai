<script lang="ts">
  import type { ArchiveRow, SorterSnapshot } from "../sorter/controller";

  type Props = {
    rows: ArchiveRow[];
    counts: SorterSnapshot["archiveLiveCounts"];
  };

  let { rows, counts }: Props = $props();

  const summary = $derived(
    `${counts.sorted} sorted · ${counts.review ?? 0} review · ${counts.skipped} skipped · ${counts.errors} errors`,
  );
</script>

<section class="min-w-0" aria-label="Live archive results">
  <p class="truncate text-xs text-ink-muted tabular-nums">{summary}</p>
  <ul class="mt-2 flex min-w-0 gap-2 overflow-x-auto pb-1">
    {#each rows as row, index (`${index}-${row.source}`)}
      <li class="flex w-24 shrink-0 flex-col gap-1 rounded-md border border-line bg-panel p-2">
        {#if row.url}
          <img
            src={row.url}
            alt={row.source}
            class="aspect-square w-full rounded object-cover"
            loading="lazy"
            decoding="async"
          />
        {:else}
          <div class="aspect-square w-full rounded bg-accent-soft" aria-hidden="true"></div>
          <span class="sr-only">{row.source}</span>
        {/if}
        <span class="truncate text-xs font-medium text-ink">{row.source}</span>
        <span class="truncate text-xs text-ink-muted">{row.category || row.status}</span>
      </li>
    {/each}
  </ul>
</section>
