<script lang="ts">
  import type { SorterItem } from "../sorter/controller";
  import Badge from "../ui/Badge.svelte";

  type Props = {
    items: SorterItem[];
  };

  let { items }: Props = $props();
</script>

<ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
  {#each items as item (item.id)}
    <li class="flex min-w-0 flex-col rounded-md border border-line bg-panel p-2">
      <img
        src={item.url}
        alt=""
        class="aspect-square w-full rounded object-cover"
        loading="lazy"
        decoding="async"
      />
      <div class="flex min-w-0 flex-col gap-1 pt-2">
        <span class="truncate text-sm font-medium text-ink">{item.name}</span>
        <span class="text-xs text-ink-muted tabular-nums">{item.ms} ms</span>
        <div class="flex flex-wrap gap-1">
          {#each item.scores as score (score.label)}
            <Badge tone="accent">
              {score.label} · {Math.round(score.score * 100)}%
            </Badge>
          {/each}
        </div>
      </div>
    </li>
  {/each}
</ul>
