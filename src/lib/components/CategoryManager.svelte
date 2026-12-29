<script lang="ts">
  import { onMount } from "svelte";

  import { getAppContext } from "../app/context";
  import {
    loadPresets,
    removePreset,
    saveNamedPreset,
    writePresets,
    type SavedPreset,
  } from "../categories/presets";
  import {
    DOCUMENT_SCAN_PROFILE,
    PHOTO_ARCHIVE_PROFILE,
    profilesForPreset,
    type CategoryProfileSet,
  } from "../categories/profiles";
  import { openCategoryStore } from "../categories/store";
  import type { CategoryProfile, CategoryStore } from "../categories/types";
  import Button from "../ui/Button.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import Icon from "../ui/Icon.svelte";
  import TextField, { textFieldVariants } from "../ui/TextField.svelte";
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

  type BuiltInPresetId = "photo" | "documents";

  const BUILT_IN_PRESETS: Record<
    BuiltInPresetId,
    { name: string; description: string; set: CategoryProfileSet }
  > = {
    photo: {
      name: "Photo archive",
      description: "People, food, animals, nature, architecture, art and transport.",
      set: PHOTO_ARCHIVE_PROFILE,
    },
    documents: {
      name: "Documents & scans",
      description: "Documents, screenshots, receipts, handwritten notes and photographs.",
      set: DOCUMENT_SCAN_PROFILE,
    },
  };
  const BUILT_IN_PRESET_ORDER: readonly BuiltInPresetId[] = ["photo", "documents"];

  const inputClass = `${textFieldVariants({})} min-w-0`;
  let rows = $state<Row[]>([]);
  let store: CategoryStore | null = null;
  let error = $state<string | null>(null);
  let presetDialogOpen = $state(false);
  let presetChoice = $state<BuiltInPresetId>("photo");
  let presets = $state<SavedPreset[]>([]);
  let saveDialogOpen = $state(false);
  let presetName = $state("");
  let presetError = $state<string | null>(null);
  let applyDialogOpen = $state(false);
  let applyTarget = $state<SavedPreset | null>(null);
  let deleteDialogOpen = $state(false);
  let deleteTarget = $state<SavedPreset | null>(null);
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
    presets = loadPresets(localStorage);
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

  /** Overwrites labels and hints from a set; learned examples for kept labels stay. */
  async function writePresetSet(set: CategoryProfileSet, close: () => void): Promise<void> {
    if (store === null) {
      return;
    }
    try {
      const profiles = await store.all();
      const next = profilesForPreset(set, profiles, Date.now());
      for (const profile of next) {
        await store.put(profile);
      }
      const byLabel = new Map(next.map((profile) => [profile.label, profile]));
      rows = set.labels.map((label) => makeRow(label, byLabel.get(label)));
      app.updateLabels(set.labels.join("\n"));
      close();
    } catch (error_) {
      setError(error_);
    }
  }

  /** Built-in presets use the same path as saved presets; opening resets to photo archive. */
  function openPresetDialog(): void {
    presetChoice = "photo";
    presetDialogOpen = true;
  }

  async function applyPreset(): Promise<void> {
    await writePresetSet(BUILT_IN_PRESETS[presetChoice].set, () => (presetDialogOpen = false));
  }

  function openSaveDialog(): void {
    presetName = "";
    presetError = null;
    saveDialogOpen = true;
  }

  /** Saves the current rows locally; a rejected name keeps the dialog open. */
  function savePreset(): void {
    const result = saveNamedPreset(
      presets,
      presetName,
      rows.map((row) => row.label),
      rows.map((row) => row.hint),
      crypto.randomUUID(),
    );
    if (result.error) {
      presetError = result.error;
      return;
    }

    writePresets(localStorage, result.presets);
    presets = result.presets;
    presetName = "";
    presetError = null;
    saveDialogOpen = false;
  }

  async function applySavedPreset(preset: SavedPreset): Promise<void> {
    await writePresetSet(
      { labels: preset.labels, hints: preset.hints },
      () => (applyDialogOpen = false),
    );
  }

  /** Removes only the saved preset; profiles and corrections stay untouched. */
  function deleteSavedPreset(preset: SavedPreset): void {
    const next = removePreset(presets, preset.id);
    writePresets(localStorage, next);
    presets = next;
    deleteDialogOpen = false;
  }
</script>

<div class="flex flex-col gap-2 rounded-md border border-line bg-panel p-3">
  <div class="flex flex-wrap items-center justify-between gap-2">
    <h2 class="text-sm font-medium text-ink">Categories</h2>
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="soft" onclick={openPresetDialog}>Use preset…</Button>
      <Button size="sm" variant="soft" onclick={openSaveDialog}>Save current as preset</Button>
      <Button size="sm" onclick={addCategory}>+ Add category</Button>
    </div>
  </div>
  <p class="text-xs text-ink-muted">Hints and examples stay on this device.</p>

  {#if presets.length > 0}
    <div class="flex flex-wrap items-center gap-2 border-t border-line pt-2">
      <span class="text-xs text-ink-muted">Saved presets:</span>
      {#each presets as preset (preset.id)}
        <div class="inline-flex items-center gap-1 rounded-md border border-line bg-panel p-1">
          <Button
            size="sm"
            variant="soft"
            class="pointer-coarse:min-w-11"
            ariaLabel={`Apply preset ${preset.name}`}
            onclick={() => {
              applyTarget = preset;
              applyDialogOpen = true;
            }}
          >
            {preset.name}
          </Button>
          <Button
            bare
            size="sm"
            class="size-8 rounded text-ink-muted hover:bg-danger-soft hover:text-danger pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            ariaLabel={`Delete preset ${preset.name}`}
            onclick={() => {
              deleteTarget = preset;
              deleteDialogOpen = true;
            }}
          >
            <Icon name="trash" size={16} />
          </Button>
        </div>
      {/each}
    </div>
  {/if}

  <Dialog bind:open={presetDialogOpen} size="sm">
    {#snippet title()}Replace categories?{/snippet}
    {#snippet description()}
      Replaces the labels and hints with the selected preset. Learned examples for labels that
      remain are kept.
    {/snippet}
    <fieldset class="flex flex-col gap-2">
      <legend class="sr-only">Preset</legend>
      {#each BUILT_IN_PRESET_ORDER as id (id)}
        {@const preset = BUILT_IN_PRESETS[id]}
        <label
          class="flex cursor-pointer items-start gap-3 rounded-md border border-line bg-panel p-3 transition-colors focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-2 focus-within:ring-offset-canvas has-checked:border-accent has-checked:bg-accent-soft"
        >
          <input
            type="radio"
            name="built-in-preset"
            value={id}
            bind:group={presetChoice}
            class="mt-0.5 size-4 shrink-0 accent-accent"
          />
          <span class="flex flex-col gap-0.5">
            <span class="text-sm font-medium text-ink">{preset.name}</span>
            <span class="text-xs text-ink-muted">{preset.description}</span>
          </span>
        </label>
      {/each}
    </fieldset>
    <div class="mt-4 flex flex-wrap items-center gap-2">
      <Button size="sm" variant="soft" onclick={() => (presetDialogOpen = false)}>Cancel</Button>
      <Button size="sm" onclick={() => void applyPreset()}>Confirm</Button>
    </div>
  </Dialog>

  <Dialog bind:open={saveDialogOpen} size="sm">
    {#snippet title()}Save current as preset{/snippet}
    {#snippet description()}
      Stores the current labels and hints on this device under a name.
    {/snippet}
    <TextField
      label="Preset name"
      bind:value={presetName}
      error={presetError ?? undefined}
      placeholder="e.g. Documents"
    />
    <div class="mt-4 flex flex-wrap items-center gap-2">
      <Button size="sm" onclick={savePreset}>Save</Button>
      <Button size="sm" variant="soft" onclick={() => (saveDialogOpen = false)}>Cancel</Button>
    </div>
  </Dialog>

  <Dialog bind:open={applyDialogOpen} size="sm">
    {#snippet title()}Apply preset {applyTarget?.name}?{/snippet}
    {#snippet description()}
      Replaces the labels and hints with this preset. Learned examples for labels that remain are
      kept.
    {/snippet}
    <Button size="sm" variant="soft" class="mr-2" onclick={() => (applyDialogOpen = false)}>
      Cancel
    </Button>
    <Button
      size="sm"
      onclick={() => {
        if (applyTarget !== null) {
          void applySavedPreset(applyTarget);
        }
      }}
    >
      Confirm
    </Button>
  </Dialog>

  <Dialog bind:open={deleteDialogOpen} size="sm">
    {#snippet title()}Delete preset {deleteTarget?.name}?{/snippet}
    {#snippet description()}
      Removes the saved preset only. Category hints, examples and corrections stay on this device.
    {/snippet}
    <Button size="sm" variant="soft" class="mr-2" onclick={() => (deleteDialogOpen = false)}>
      Cancel
    </Button>
    <Button
      size="sm"
      tone="danger"
      onclick={() => {
        if (deleteTarget !== null) {
          deleteSavedPreset(deleteTarget);
        }
      }}
    >
      Confirm
    </Button>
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
