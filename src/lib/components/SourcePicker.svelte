<script lang="ts">
  import Badge from "../ui/Badge.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import Icon from "../ui/Icon.svelte";

  type Props = {
    disabled: boolean;
    pending: number;
    onFiles: (files: readonly File[]) => void;
    onArchive: (file: File) => void;
  };

  let { disabled, pending, onFiles, onArchive }: Props = $props();

  let photosInput: HTMLInputElement | undefined;
  let archiveInput: HTMLInputElement | undefined;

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
    <div class="flex min-w-0 flex-col gap-2">
      <span class="inline-flex items-center gap-2 text-sm font-medium text-ink">
        <Icon name="photos" />
        Individual photos
      </span>
      <input
        bind:this={photosInput}
        type="file"
        accept="image/*"
        multiple
        class="hidden"
        {disabled}
        onchange={pickPhotos}
      />
      <div class="flex flex-wrap items-center gap-2">
        <Button size="md" variant="soft" {disabled} onclick={() => photosInput?.click()}>
          Choose photos
        </Button>
        <span class="text-xs text-ink-muted">No file chosen</span>
      </div>
    </div>

    <div
      class="flex min-w-0 flex-col gap-2 border-t border-line pt-3 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-4"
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
        bind:this={archiveInput}
        type="file"
        accept=".zip,application/zip"
        class="hidden"
        {disabled}
        onchange={pickArchive}
      />
      <div class="flex flex-wrap items-center gap-2">
        <Button size="md" variant="soft" {disabled} onclick={() => archiveInput?.click()}>
          Choose a ZIP
        </Button>
        <span class="text-xs text-ink-muted">No file chosen</span>
      </div>
    </div>
  </div>

  {#if pending > 0}
    <div class="mt-2">
      <Badge tone="accent" live="polite">processing: {pending}</Badge>
    </div>
  {/if}
</Card>
