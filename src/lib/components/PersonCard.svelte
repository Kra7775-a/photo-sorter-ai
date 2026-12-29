<script lang="ts">
  import Button from "../ui/Button.svelte";
  import { textFieldVariants } from "../ui/TextField.svelte";

  type MergeTarget = { id: string; name: string };

  type Props = {
    /** Display name: the person's name, or `Person N` for an unnamed cluster. */
    label: string;
    /** Faces in this group. */
    faceCount: number;
    /** Distinct photos in this group. */
    photoCount: number;
    /** Object URL of a representative photo, kept alive by the page. */
    previewUrl?: string;
    /** Persisted name; empty while the cluster is unnamed. */
    name: string;
    /** Other people this group can be merged into. */
    targets: MergeTarget[];
    onName: (name: string) => void;
    onMerge: (targetId: string) => void;
    onDelete: () => void;
  };

  let {
    label,
    faceCount,
    photoCount,
    previewUrl,
    name,
    targets,
    onName,
    onMerge,
    onDelete,
  }: Props = $props();

  let target = $state("");
  const inputClass = `${textFieldVariants({})} min-h-11 min-w-0`;
  const selectClass =
    "h-11 w-full min-w-0 rounded-md border border-line bg-panel px-3 text-sm text-ink outline-none transition-colors hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
</script>

<article class="flex h-full min-w-0 flex-col gap-3 rounded-md border border-line bg-panel p-3">
  <div class="flex items-start gap-3">
    <div class="h-16 w-16 shrink-0 overflow-hidden rounded bg-accent-soft">
      {#if previewUrl !== undefined}
        <img src={previewUrl} alt="" class="h-full w-full object-cover" />
      {:else}
        <span
          class="flex h-full items-center justify-center px-1 text-center text-xs text-ink-muted"
        >
          No photo
        </span>
      {/if}
    </div>
    <div class="min-w-0 flex-1">
      <h3 class="truncate font-display text-base leading-snug font-medium text-ink">{label}</h3>
      <p class="mt-1 text-xs text-ink-muted tabular-nums">
        {faceCount}
        {faceCount === 1 ? "face" : "faces"} in {photoCount}
        {photoCount === 1 ? "photo" : "photos"}
      </p>
    </div>
  </div>

  <label class="flex flex-col gap-1">
    <span class="text-sm font-medium text-ink">Name for {label}</span>
    <input
      type="text"
      class={inputClass}
      value={name}
      placeholder={label}
      autocomplete="off"
      onchange={(event) => onName(event.currentTarget.value)}
    />
  </label>

  <div class="mt-auto flex flex-wrap items-end gap-2">
    <label class="min-w-0 flex-1">
      <span class="text-sm font-medium text-ink">Merge {label} into</span>
      <select class={selectClass} bind:value={target} disabled={targets.length === 0}>
        {#if targets.length === 0}
          <option value="">No other people yet</option>
        {:else}
          <option value="">Choose a person</option>
          {#each targets as person (person.id)}
            <option value={person.id}>{person.name}</option>
          {/each}
        {/if}
      </select>
    </label>
    <Button
      variant="soft"
      size="md"
      class="min-h-11"
      disabled={target === ""}
      onclick={() => onMerge(target)}
    >
      Merge
    </Button>
    <Button
      variant="ghost"
      tone="danger"
      size="md"
      class="min-h-11"
      ariaLabel={`Delete person ${label}`}
      onclick={onDelete}
    >
      Delete
    </Button>
  </div>
</article>
