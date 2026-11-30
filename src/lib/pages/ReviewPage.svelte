<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import AppHeader from "../components/AppHeader.svelte";
  import {
    createReviewController,
    reviewReportCsv,
    type ReviewSnapshot,
  } from "../review/controller";
  import Alert from "../ui/Alert.svelte";
  import Badge from "../ui/Badge.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import Dialog from "../ui/Dialog.svelte";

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

  const pageCount = $derived(Math.max(1, Math.ceil(view.total / PAGE_SIZE)));
  const visible = $derived(view.items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE));
  const reviewLabel = $derived(`${view.total} ${view.total === 1 ? "photo" : "photos"} to review`);
  const categories = $derived(
    [...new Set(view.items.flatMap((i) => [i.candidate, i.runnerUp, i.category]))]
      .filter((v): v is string => v !== null && v !== "")
      .sort(),
  );

  const unsubscribe = controller.subscribe(() => {
    view = controller.snapshot();
  });

  // Object URLs belong to the visible page only; every page change or view
  // refresh revokes the previous batch before the new one is installed.
  $effect(() => {
    const urls: Record<string, string> = {};

    for (const item of visible) {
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

<svelte:head>
  <title>Review — AI Photo Sorter</title>
</svelte:head>

<AppHeader />

<main class="mx-auto flex min-h-svh w-full max-w-3xl flex-col gap-8 px-4 py-8 sm:px-6 sm:py-12">
  <header class="border-b border-line pb-6">
    <h1 class="text-3xl font-semibold tracking-tight text-ink">Review uncertain photos</h1>
    <p class="mt-3 max-w-xl text-sm leading-relaxed text-ink-muted">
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
      <a href="/app" class={deskLink}>Go to Sorter</a>
    </Card>
  {:else}
    <Card padding="none">
      <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 px-4 py-4 sm:px-6">
        <Badge tone="accent" size="md">{reviewLabel}</Badge>
        <p class="text-xs text-ink-muted tabular-nums">Page {page} of {pageCount}</p>
      </div>
      <ul class="border-t border-line">
        {#each visible as item (item.id)}
          <li class="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-6">
            <button
              class={rowToggle}
              aria-expanded={expandedId === item.id}
              onclick={() => toggle(item.id)}
            >
              <span class="shrink-0 rounded-xl bg-canvas p-1 ring-1 ring-line"
                ><img src={previews[item.id]} {...thumbAttrs} /></span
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
                aria-hidden="true">{expandedId === item.id ? "−" : "+"}</span
              >
            </button>
            <label class="sr-only" for={`category-${item.id}`}>Category for {item.source}</label>
            <select
              id={`category-${item.id}`}
              class={categorySelect}
              value={item.category ?? ""}
              onchange={(event) => setCategory(item.id, event.currentTarget.value || null)}
            >
              <option value="">Skip</option>
              {#each categories as category (category)}
                <option value={category}>{category}</option>
              {/each}
            </select>
            {#if expandedId === item.id}
              <div class="flex w-full flex-wrap gap-5 rounded-xl bg-canvas p-4 ring-1 ring-line">
                <img src={previews[item.id]} alt={item.source} {...previewAttrs} />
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
                  The model was {Math.round(item.score * 100)}% sure; {item.runnerUp ??
                    "another label"} was close.
                </p>
                {#if item.category !== item.candidate}
                  <button class={deskLink} onclick={() => setCategory(item.id, item.candidate)}
                    >Reset to suggested category</button
                  >
                {/if}
              </div>
            {/if}
          </li>
        {/each}
      </ul>
      {#if pageCount > 1}
        <div class="flex items-center justify-between gap-3 border-t border-line px-4 py-4 sm:px-6">
          <Button size="lg" variant="soft" disabled={page <= 1} onclick={() => (page -= 1)}
            >Previous</Button
          >
          <Button size="lg" variant="soft" disabled={page >= pageCount} onclick={() => (page += 1)}
            >Next</Button
          >
        </div>
      {/if}
    </Card>
  {/if}
  {#if view.total > 0}
    <div class="flex flex-wrap items-start gap-3 border-t border-line pt-6">
      {#if actionError !== null}<div class="w-full">
          <Alert tone="danger" role="alert">{actionError}</Alert>
        </div>{/if}
      <div>
        <Button size="lg" disabled={view.busy || !view.archiveReady} onclick={rebuild}
          >Save &amp; rebuild ZIP</Button
        >
        <p class="mt-1 pl-1 text-xs text-ink-muted">Downloads photos-reviewed.zip</p>
      </div>
      <Button variant="ghost" size="lg" disabled={view.busy} onclick={report}
        >Export report.csv</Button
      >
      <Button variant="ghost" size="lg" disabled={view.busy} onclick={saveOnly}>Save only</Button>
      {#if saved}
        <Button variant="ghost" size="lg" tone="danger" disabled={view.busy} onclick={openClear}
          >Clear review data</Button
        >
        <Dialog bind:open={confirmClear} size="sm">
          {#snippet title()}Clear review data?{/snippet}
          {#snippet description()}Deletes your decisions and archive. Cannot be undone.{/snippet}
          <Button size="lg" variant="soft" class="mr-2" onclick={() => (confirmClear = false)}
            >Cancel</Button
          >
          <Button size="lg" tone="danger" disabled={view.busy} onclick={clearData}>Confirm</Button>
        </Dialog>
      {/if}
    </div>
  {/if}
</main>
