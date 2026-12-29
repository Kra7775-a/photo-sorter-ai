<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import AppHeader from "../components/AppHeader.svelte";
  import ReviewCluster from "../components/ReviewCluster.svelte";
  import ReviewRow from "../components/ReviewRow.svelte";
  import { clusterItems } from "../review/cluster";
  import {
    createReviewController,
    reviewReportCsv,
    type ReviewSnapshot,
  } from "../review/controller";
  import { moveReviewFocus } from "../review/keyboard";
  import { suggestibleIds } from "../review/suggestions";
  import type { ReviewItem } from "../review/types";
  import Alert from "../ui/Alert.svelte";
  import Badge from "../ui/Badge.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import Dialog from "../ui/Dialog.svelte";
  import Switch from "../ui/Switch.svelte";

  const PAGE_SIZE = 50;
  const controller = createReviewController();

  let view = $state.raw<ReviewSnapshot>(controller.snapshot());
  let page = $state(1);
  let expandedId = $state<string | null>(null);
  let previews = $state.raw<Record<string, string>>({});
  let downloadUrl = $state<string | null>(null);
  let saved = $state(false);
  let actionError = $state<string | null>(null);
  let confirmClear = $state(false);
  let confirmAccept = $state(false);
  let groupingOverride = $state<boolean | null>(null);

  const suggestible = $derived(suggestibleIds(view.items));
  const suggested = $derived(view.items.filter((item) => suggestible.includes(item.id)));
  const hasEmbeddings = $derived(
    view.items.some((item) => Array.isArray(item.embedding) && item.embedding.length > 0),
  );
  const grouping = $derived(groupingOverride ?? hasEmbeddings);
  const clusters = $derived(clusterItems(view.items));
  const resolved = $derived(view.items.filter((item) => item.category !== null));
  const pagedCount = $derived(grouping ? clusters.length : view.items.length);
  const pageCount = $derived(Math.max(1, Math.ceil(pagedCount / PAGE_SIZE)));
  const offset = $derived((page - 1) * PAGE_SIZE);
  const visibleClusters = $derived(grouping ? clusters.slice(offset, offset + PAGE_SIZE) : []);
  const visibleRows = $derived(grouping ? resolved : view.items.slice(offset, offset + PAGE_SIZE));
  const shown = $derived([...visibleClusters.flatMap((cluster) => cluster.items), ...visibleRows]);
  const reviewLabel = $derived(`${view.total} ${view.total === 1 ? "photo" : "photos"} to review`);
  const categories = $derived(
    [...new Set(view.items.flatMap((i) => [i.candidate, i.runnerUp, i.category]))]
      .filter((v): v is string => v !== null && v !== "")
      .sort(),
  );

  const unsubscribe = controller.subscribe(() => {
    view = controller.snapshot();
  });

  // Object URLs belong to the visible rows only; every page change or view
  // refresh revokes the previous batch before the new one is installed.
  $effect(() => {
    const urls: Record<string, string> = {};

    for (const item of shown) {
      urls[item.id] = URL.createObjectURL(item.image);
    }
    previews = urls;

    return () => {
      for (const url of Object.values(urls)) {
        URL.revokeObjectURL(url);
      }
    };
  });

  $effect(() => {
    if (page > pageCount) {
      page = pageCount;
    }
  });

  onMount(() => {
    void controller.load();
  });

  onDestroy(() => {
    unsubscribe();
    for (const url of Object.values(previews)) {
      URL.revokeObjectURL(url);
    }
    if (downloadUrl !== null) {
      URL.revokeObjectURL(downloadUrl);
    }
  });

  function triggerDownload(blob: Blob, name: string): void {
    if (downloadUrl !== null) {
      URL.revokeObjectURL(downloadUrl);
    }
    const url = URL.createObjectURL(blob);
    downloadUrl = url;
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    anchor.click();
  }

  function setCategory(id: string, category: string | null): void {
    controller.setCategory(id, category);
    saved = false;
  }

  function acceptSuggestions(): void {
    for (const item of suggested) {
      setCategory(item.id, item.candidate);
    }
    confirmAccept = false;
  }

  function assignCluster(items: ReviewItem[], category: string): void {
    for (const item of items) {
      if (item.category === null) {
        setCategory(item.id, category);
      }
    }
  }

  async function act(kind: "rebuild" | "save" | "report" | "clear"): Promise<void> {
    actionError = null;
    try {
      if (kind === "rebuild") {
        const blob = await controller.rebuild();
        saved = true;
        triggerDownload(blob, "photos-reviewed.zip");
      } else if (kind === "save") {
        await controller.saveOnly();
        saved = true;
      } else if (kind === "report") {
        await controller.saveOnly();
        triggerDownload(
          new Blob([reviewReportCsv(view.items)], { type: "text/csv;charset=utf-8" }),
          "review-report.csv",
        );
      } else {
        await controller.clear();
        saved = false;
        confirmClear = false;
        page = 1;
        expandedId = null;
      }
    } catch (error) {
      const label = { rebuild: "rebuild", save: "save", report: "export", clear: "clear" }[kind];
      actionError = `Could not ${label}: ${error instanceof Error ? error.message : String(error)}`;
      saved = false;
      confirmClear = false;
    }
  }

  function toggle(id: string): void {
    expandedId = expandedId === id ? null : id;
  }

  const openClear = () => (confirmClear = true);
  const rebuild = () => void act("rebuild");
  const report = () => void act("report");
  const saveOnly = () => void act("save");
  const clearData = () => void act("clear");
</script>

<svelte:head>
  <title>Review — AI Photo Sorter</title>
</svelte:head>

<svelte:window onkeydown={moveReviewFocus} />

<AppHeader />

<main class="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-8 px-6 py-10 sm:py-12">
  <header class="border-b border-line pb-6">
    <h1 class="font-display text-4xl leading-tight font-medium text-ink sm:text-5xl">
      Review uncertain photos
    </h1>
    <p class="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted">
      These photos had two labels too close to call. Pick the right category, then download the
      corrected archive. Everything stays in this browser.
    </p>
  </header>
  {#if view.error !== null && actionError === null}
    <Alert tone="danger" role="alert">{view.error}</Alert>
  {:else if saved && actionError === null}
    <Alert tone="accent" role="status">Review decisions saved locally.</Alert>
  {/if}
  {#if view.busy && view.total === 0}
    <Card padding="sm"><p class="text-sm text-ink-muted">Loading review queue…</p></Card>
  {:else if view.total === 0 || !view.archiveReady}
    <Card padding="sm">
      <p class="text-sm leading-relaxed text-ink-muted">
        {view.total === 0
          ? "No review queue yet. Sort a ZIP archive in the Sorter to collect uncertain photos here."
          : "The stored sorted archive for this review is missing, so a corrected ZIP cannot be built. Your decisions can still be saved or exported."}
      </p>
      <a
        href="/app"
        class="inline-flex min-h-11 items-center rounded text-sm font-medium text-accent underline underline-offset-4 transition-colors outline-none hover:text-accent-strong focus-visible:ring-2 focus-visible:ring-focus"
      >
        Go to Sorter
      </a>
    </Card>
  {:else}
    <Card padding="none">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 px-4 py-4 sm:px-6">
        <Badge tone="accent" size="md">{reviewLabel}</Badge>
        <p class="text-xs text-ink-muted tabular-nums">
          {resolved.length} of {view.total} decided · Page {page} of {pageCount}
        </p>
        {#if suggestible.length > 0}
          <Dialog bind:open={confirmAccept} size="sm">
            {#snippet trigger()}Accept suggestions above 50% ({suggestible.length}){/snippet}
            {#snippet title()}Accept {suggestible.length} suggestions?{/snippet}
            {#snippet description()}
              Accepts the suggested category for every undecided photo at or above 50% confidence.
              Each decision can still be changed here.
            {/snippet}
            <Button size="md" variant="soft" onclick={() => (confirmAccept = false)}>Cancel</Button>
            <Button size="md" onclick={acceptSuggestions}>Confirm</Button>
          </Dialog>
        {/if}
      </div>
      {#if hasEmbeddings}
        <div class="border-t border-line px-4 py-3 sm:px-6">
          <Switch
            checked={grouping}
            label="Group similar photos"
            description="Near-identical uncertain photos share one decision. Already resolved photos are left alone."
            onchange={(next) => (groupingOverride = next)}
          />
        </div>
      {/if}
      {#if grouping}
        {#each visibleClusters as cluster (cluster.id)}
          <ReviewCluster
            {cluster}
            {previews}
            {expandedId}
            {categories}
            onToggle={toggle}
            onCategory={setCategory}
            onAssignAll={assignCluster}
          />
        {/each}
      {/if}
      {#if visibleRows.length > 0}
        <ul
          class="grid grid-cols-2 gap-3 border-t border-line px-4 py-4 sm:grid-cols-3 sm:px-6 lg:grid-cols-4"
        >
          {#each visibleRows as item (item.id)}
            <ReviewRow
              {item}
              preview={previews[item.id]}
              expanded={expandedId === item.id}
              {categories}
              onToggle={() => toggle(item.id)}
              onCategory={(category) => setCategory(item.id, category)}
            />
          {/each}
        </ul>
      {/if}
      {#if pageCount > 1}
        <div class="flex items-center justify-between gap-3 border-t border-line px-4 py-4 sm:px-6">
          <Button size="md" variant="soft" disabled={page <= 1} onclick={() => (page -= 1)}>
            Previous
          </Button>
          <Button size="md" variant="soft" disabled={page >= pageCount} onclick={() => (page += 1)}>
            Next
          </Button>
        </div>
      {/if}
    </Card>
  {/if}
  {#if view.total > 0}
    <div class="flex flex-wrap items-start gap-3 border-t border-line pt-6">
      {#if actionError !== null}
        <div class="w-full">
          <Alert tone="danger" role="alert">{actionError}</Alert>
        </div>
      {/if}
      <div>
        <Button size="md" disabled={view.busy || !view.archiveReady} onclick={rebuild}>
          Save &amp; rebuild ZIP
        </Button>
        <p class="mt-1 pl-1 text-xs text-ink-muted">Downloads photos-reviewed.zip</p>
      </div>
      <Button variant="ghost" size="md" disabled={view.busy} onclick={report}>
        Export report.csv
      </Button>
      <Button variant="ghost" size="md" disabled={view.busy} onclick={saveOnly}>Save only</Button>
      {#if saved}
        <Button variant="ghost" size="md" tone="danger" disabled={view.busy} onclick={openClear}>
          Clear review data
        </Button>
        <Dialog bind:open={confirmClear} size="sm">
          {#snippet title()}Clear review data?{/snippet}
          {#snippet description()}Deletes your decisions and archive. Cannot be undone.{/snippet}
          <Button size="md" variant="soft" class="mr-2" onclick={() => (confirmClear = false)}>
            Cancel
          </Button>
          <Button size="md" tone="danger" disabled={view.busy} onclick={clearData}>Confirm</Button>
        </Dialog>
      {/if}
    </div>
  {/if}
</main>
