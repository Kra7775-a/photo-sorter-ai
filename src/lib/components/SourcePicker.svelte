<script lang="ts">
  import Badge from "../ui/Badge.svelte";
  import Card from "../ui/Card.svelte";
  import Icon from "../ui/Icon.svelte";

  type Props = {
    disabled: boolean;
    pending: number;
    onFiles: (files: readonly File[]) => void;
    onArchive: (file: File) => void;
  };

  let { disabled, pending, onFiles, onArchive }: Props = $props();

  // File inputs share one look: native picker button themed via `file:` variants.
  const fileInputClass =
    "min-w-0 rounded-md text-sm text-ink-muted outline-none file:mr-3 file:rounded-md file:border-0 file:bg-accent-soft file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink hover:file:bg-accent-line focus-visible:ring-2 focus-visible:ring-focus disabled:cursor-not-allowed disabled:opacity-60 pointer-coarse:file:min-h-11";

  function pickPhotos(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);

    // Reset so picking the same file again still fires `change`.
    input.value = "";
    onFiles(files);
  }

  function pickArchive(event: Event): void {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];

    // Allow picking the same archive again after a run.
    input.value = "";

    if (file) {
      onArchive(file);
    }
  }
</script>

<Card padding="sm">
  <div class="grid gap-3 sm:grid-cols-2 sm:gap-4">
    <label class="flex min-w-0 flex-col gap-1">
      <span class="inline-flex items-center gap-2 text-sm font-medium text-ink">
        <Icon name="photos" />
        Individual photos
      </span>
      <input
        type="file"
        accept="image/*"
        multiple
        class={fileInputClass}
        {disabled}
        onchange={pickPhotos}
      />
    </label>

    <label
      class="flex min-w-0 flex-col gap-1 border-t border-line pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4"
    >
      <span class="inline-flex items-center gap-2 text-sm font-medium text-ink">
        <Icon name="archive" />
        Or a ZIP archive
      </span>
      <span class="text-xs text-ink-muted">
        Photos are classified and returned in a new archive, sorted into category folders. A
        report.csv with the results is added to the root.
      </span>
      <input
        type="file"
        accept=".zip,application/zip"
        class={fileInputClass}
        {disabled}
        onchange={pickArchive}
      />
    </label>
  </div>

  {#if pending > 0}
    <div class="mt-2">
      <Badge tone="accent" live="polite">processing: {pending}</Badge>
    </div>
  {/if}
</Card>
