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
    "group flex min-h-11 min-w-0 w-full items-center gap-4 rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas sm:w-auto sm:flex-1";
  const categorySelect =
    "h-11 rounded-lg border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const thumbAttrs = {
    alt: "",
    loading: "lazy" as const,
    class: "size-12 rounded-lg object-cover",
  };
  const previewAttrs = {
    width: "256",
    height: "256",
    class: "max-h-64 max-w-full rounded-lg object-contain",
  } as const;
</script>

<li class="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
  <Button bare class={rowToggle} ariaExpanded={expanded} onclick={onToggle}>
    <span class="shrink-0 rounded-xl bg-canvas p-1 ring-1 ring-line"
      ><img src={preview} {...thumbAttrs} /></span
    >
    <span class="min-w-0 flex-1">
      <span class="block truncate text-sm font-medium text-ink">{item.source}</span>
      <span class="mt-1 block truncate text-xs text-ink-muted tabular-nums"
        >{item.candidate} · {(item.score * 100).toFixed(1)}% · runner-up {item.runnerUp ??
          "—"}</span
      >
    </span>
    <span
      class="grid size-7 shrink-0 place-items-center rounded-full border border-line text-sm text-ink-muted transition-colors group-hover:border-accent-line group-hover:text-accent"
      aria-hidden="true">{expanded ? "−" : "+"}</span
    >
  </Button>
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
    <div class="flex w-full flex-wrap gap-5 rounded-xl bg-canvas p-4 ring-1 ring-line">
      <img src={preview} alt={item.source} {...previewAttrs} />
      <dl
        class="grid min-w-48 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm font-medium text-ink-muted tabular-nums"
      >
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
      <p class="w-full text-sm text-ink-muted">
        The model was {Math.round(item.score * 100)}% sure; {item.runnerUp ?? "another label"} was close.
      </p>
      {#if item.category !== item.candidate}
        <Button bare class={deskLink} onclick={() => onCategory(item.candidate)}
          >Reset to suggested category</Button
        >
      {/if}
    </div>
  {/if}
</li>
