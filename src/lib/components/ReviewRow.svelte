<script lang="ts">
  import type { ReviewItem } from "../review/types";
  import Button from "../ui/Button.svelte";

  type Props = {
    item: ReviewItem;
    preview: string | undefined;
    expanded: boolean;
    categories: string[];
    onToggle: () => void;
    onCategory: (category: string | null) => void;
  };

  let { item, preview, expanded, categories, onToggle, onCategory }: Props = $props();

  const deskLink =
    "inline-flex min-h-11 items-center rounded text-sm font-medium text-accent underline underline-offset-4 outline-none transition-colors hover:text-accent-strong focus-visible:ring-2 focus-visible:ring-focus";
  const rowToggle =
    "group flex min-h-11 min-w-0 w-full flex-col items-stretch rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const categorySelect =
    "mt-2 h-11 w-full min-w-0 rounded-md border border-line bg-canvas px-2 text-sm text-ink outline-none transition-colors hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const thumbAttrs = {
    alt: "",
    loading: "lazy" as const,
    decoding: "async" as const,
    class: "aspect-square w-full rounded object-cover",
  };
  const previewAttrs = {
    width: "256",
    height: "256",
    class: "max-h-64 max-w-full rounded object-contain",
  } as const;
</script>

<li class="flex min-w-0 flex-col rounded-md border border-line bg-panel p-3">
  <button
    type="button"
    data-review-row
    class="inline-flex items-center justify-center {rowToggle} pointer-coarse:min-h-11"
    aria-expanded={expanded}
    onclick={onToggle}
  >
    <img src={preview} {...thumbAttrs} />
    <span class="mt-2 block min-w-0 truncate text-sm font-medium text-ink">{item.source}</span>
    <span class="mt-1 block min-w-0 truncate text-xs text-ink-muted tabular-nums">
      {item.candidate} · {(item.score * 100).toFixed(1)}% · runner-up {item.runnerUp ?? "—"}
    </span>
  </button>
  <label class="sr-only" for={`category-${item.id}`}>Category for {item.source}</label>
  <select
    id={`category-${item.id}`}
    class={categorySelect}
    value={item.category ?? ""}
    onchange={(event) => onCategory(event.currentTarget.value || null)}
  >
    <option value="">Skip</option>
    {#each categories as category (category)}
      <option value={category}>{category}</option>
    {/each}
  </select>
  {#if expanded}
    <div class="mt-3 flex w-full flex-col gap-3 border-t border-line pt-3">
      <img src={preview} alt={item.source} {...previewAttrs} />
      <dl class="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-ink-muted tabular-nums">
        <dt>Candidate:</dt>
        <dd class="text-ink">{item.candidate}</dd>
        <dt>Exact score:</dt>
        <dd class="text-ink">{item.score.toFixed(4)}</dd>
        <dt>Runner-up:</dt>
        <dd class="text-ink">{item.runnerUp ?? "—"}</dd>
        <dt>Margin:</dt>
        <dd class="text-ink">{item.margin === null ? "—" : item.margin.toFixed(4)}</dd>
        <dt>Archived as:</dt>
        <dd class="break-all text-ink">{item.archivedName}</dd>
      </dl>
      <p class="text-xs leading-relaxed text-ink-muted">
        The model was {Math.round(item.score * 100)}% sure; {item.runnerUp ?? "another label"} was
        close.
      </p>
      {#if item.category !== item.candidate}
        <Button bare class={deskLink} onclick={() => onCategory(item.candidate)}>
          Reset to suggested category
        </Button>
      {/if}
    </div>
  {/if}
</li>
