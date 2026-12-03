<script lang="ts">
  import { onMount } from "svelte";

  import { getAppContext } from "../app/context";
  import { PHOTO_ARCHIVE_PROFILE, profilesForPreset } from "../categories/profiles";
  import { openCategoryStore } from "../categories/store";
  import type { CategoryProfile, CategoryStore } from "../categories/types";
  import Button from "../ui/Button.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import Icon from "../ui/Icon.svelte";
  import { textFieldVariants } from "../ui/TextField.svelte";
  import CategoriesField from "./CategoriesField.svelte";

  type Props = {
    labelsText: string;
  };

  let { labelsText }: Props = $props();
  const { app } = getAppContext();

  type Row = {
    key: string;
    label: string;
    savedLabel: string;
    hint: string;
    examples: number;
  };

  const inputClass = `${textFieldVariants({})} min-w-0`;
  let rows = $state<Row[]>([]);
  let store: CategoryStore | null = null;
  let error = $state<string | null>(null);
  let confirmPreset = $state(false);
  let disposed = false;

  const parseLabels = (text: string): string[] =>
    Array.from(
      new Set(
        text
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean),
      ),
    );

  const makeRow = (label: string, profile?: CategoryProfile): Row => ({
    key: crypto.randomUUID(),
    label,
    savedLabel: label,
    hint: profile?.hint ?? "",
    examples: profile?.exampleIds.length ?? 0,
  });

  function setError(cause: unknown): void {
    error = cause instanceof Error ? cause.message : String(cause);
  }

  onMount(() => {
    void openCategoryStore()
      .then(async (opened) => {
        if (disposed) {
          opened.close();
          return;
        }
        store = opened;
        const profiles = await opened.all();
        if (disposed) {
          return;
        }
        const byLabel = new Map(profiles.map((profile) => [profile.label, profile]));
        rows = parseLabels(labelsText).map((label) => makeRow(label, byLabel.get(label)));
      })
      .catch(setError);

    return () => {
      disposed = true;
      store?.close();
    };
  });

  /** Keep sync settings a plain label list; the hint and examples stay local. */
  function commitLabels(): void {
    app.updateLabels(
      rows
        .map((row) => row.label.trim())
        .filter(Boolean)
        .join("\n"),
    );
  }

  async function saveHint(row: Row): Promise<void> {
    if (store === null) {
      return;
    }
    try {
      const profiles = await store.all();
      const existing = profiles.find((profile) => profile.label === row.savedLabel);
      await store.put({
        label: row.savedLabel,
        hint: row.hint,
        exampleIds: existing?.exampleIds ?? [],
        updatedAt: Date.now(),
      });
    } catch (error_) {
      setError(error_);
    }
  }

  async function saveLabel(row: Row): Promise<void> {
    const next = row.label.trim();
    if (!next) {
      row.label = row.savedLabel;
      return;
    }
    if (next === row.savedLabel) {
      return;
    }
    if (rows.some((other) => other !== row && other.savedLabel === next)) {
      error = `The category "${next}" already exists.`;
      row.label = row.savedLabel;
      return;
    }

    const previous = row.savedLabel;
    try {
      // Migrates the profile key and rewrites from/to in correction history.
      await store?.rename(previous, next);
      row.savedLabel = next;
      row.label = next;
      commitLabels();
    } catch (error_) {
      setError(error_);
      row.label = previous;
    }
  }

  async function deleteCategory(row: Row): Promise<void> {
    rows = rows.filter((candidate) => candidate !== row);
    commitLabels();
    try {
      await store?.remove(row.savedLabel);
    } catch (error_) {
      setError(error_);
    }
  }

  function addCategory(): void {
    let label = "new-category";
    let suffix = 2;
    while (rows.some((row) => row.label === label)) {
      label = `new-category-${suffix++}`;
    }
    rows.push(makeRow(label));
    commitLabels();
  }

  /** The advanced textarea stays a plain string[] editor and keeps known rows. */
  function applyText(next: string): void {
    const previous = new Map(rows.map((row) => [row.savedLabel, row]));
    rows = parseLabels(next).map((label) => previous.get(label) ?? makeRow(label));
    app.updateLabels(next);
  }

  /** Overwrites labels and hints from the preset; learned examples for kept labels stay. */
  async function applyPreset(): Promise<void> {
    if (store === null) {
      return;
    }
    try {
      const profiles = await store.all();
      const next = profilesForPreset(PHOTO_ARCHIVE_PROFILE, profiles, Date.now());
      for (const profile of next) {
        await store.put(profile);
      }
      const byLabel = new Map(next.map((profile) => [profile.label, profile]));
      rows = PHOTO_ARCHIVE_PROFILE.labels.map((label) => makeRow(label, byLabel.get(label)));
      app.updateLabels(PHOTO_ARCHIVE_PROFILE.labels.join("\n"));
      confirmPreset = false;
    } catch (error_) {
      setError(error_);
    }
  }
</script>

<div class="flex flex-col gap-2 rounded-md border border-line bg-panel p-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 class="text-sm font-medium text-ink">Categories</h2>
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="soft" onclick={() => (confirmPreset = true)}
        >Use photo-archive preset</Button
      >
      <Button size="sm" onclick={addCategory}>+ Add category</Button>
    </div>
  </div>
  <p class="text-xs text-ink-muted">Hints and examples stay on this device.</p>

  <Dialog bind:open={confirmPreset} size="sm">
    {#snippet title()}Replace categories?{/snippet}
    {#snippet description()}
      Replaces the labels and hints with the photo-archive preset. Learned examples for labels that
      remain are kept.
    {/snippet}
    <Button size="sm" variant="soft" class="mr-2" onclick={() => (confirmPreset = false)}
      >Cancel</Button
    >
    <Button size="sm" tone="danger" onclick={() => void applyPreset()}>Confirm</Button>
  </Dialog>

  {#each rows as row (row.key)}
    <div
      class="grid min-w-0 gap-2 border-t border-line pt-2 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)_auto] sm:items-center"
    >
      <input
        aria-label={`Category label ${row.savedLabel}`}
        class={inputClass}
        bind:value={row.label}
        onchange={() => void saveLabel(row)}
      />
      <input
        aria-label={`Hint for ${row.savedLabel}`}
        class={inputClass}
        placeholder="e.g. vintage cars, not modern traffic"
        bind:value={row.hint}
        onchange={() => void saveHint(row)}
      />
      <div class="flex min-w-0 items-center justify-between gap-2 sm:justify-end">
        <span class="shrink-0 text-xs whitespace-nowrap text-ink-muted tabular-nums">
          {row.examples}
          {row.examples === 1 ? "example" : "examples"}
        </span>
        <Button
          bare
          size="sm"
          class="size-8 rounded text-ink-muted hover:bg-danger-soft hover:text-danger pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          ariaLabel={`Delete ${row.savedLabel}`}
          onclick={() => void deleteCategory(row)}
        >
          <Icon name="trash" size={16} />
        </Button>
      </div>
    </div>
  {/each}

  {#if error}
    <p class="text-xs text-danger" role="alert">{error}</p>
  {/if}

  <details class="border-t border-line pt-2">
    <summary
      class="cursor-pointer rounded text-xs font-medium text-ink outline-none hover:text-accent focus-visible:ring-2 focus-visible:ring-focus"
    >
      Advanced: edit labels as text
    </summary>
    <div class="mt-2">
      <CategoriesField value={labelsText} onChange={applyText} />
    </div>
  </details>
</div>
