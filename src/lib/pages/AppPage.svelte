<script lang="ts">
  import { onMount } from "svelte";

  import { getAppContext } from "../app/context";
  import AppHeader from "../components/AppHeader.svelte";
  import ArchiveLiveList from "../components/ArchiveLiveList.svelte";
  import ArchiveResultCard from "../components/ArchiveResultCard.svelte";
  import CategoryManager from "../components/CategoryManager.svelte";
  import HistoryPanel from "../components/HistoryPanel.svelte";
  import PhotoList from "../components/PhotoList.svelte";
  import ProgressPanel from "../components/ProgressPanel.svelte";
  import SourcePicker from "../components/SourcePicker.svelte";
  import { formatEta } from "../sorter/eta";
  import Alert from "../ui/Alert.svelte";
  import Card from "../ui/Card.svelte";
  import Switch from "../ui/Switch.svelte";

  const { app, view: readView } = getAppContext();
  let view = $derived(readView());
  let etaText = $derived(
    view.sorter.etaSeconds === null ? "" : ` · ${formatEta(view.sorter.etaSeconds)}`,
  );
  let shareNotice = $state<string | null>(null);

  // Returning from /review reloads the local corrections for the insights card.
  onMount(() => {
    void app.refreshInsights();

    const params = new URLSearchParams(window.location.search);
    if (params.get("share") === "1") {
      params.delete("share");
      const query = params.toString();
      window.history.replaceState(
        window.history.state,
        "",
        `${window.location.pathname}${query === "" ? "" : `?${query}`}${window.location.hash}`,
      );
      void app.consumeSharedFiles().then((count) => {
        if (count === 0) {
          shareNotice = "No shared photos found.";
        }
      });
    }

    const prefetch = () => void app.prepareModel().catch(() => undefined);
    if (typeof requestIdleCallback === "function") {
      const handle = requestIdleCallback(prefetch);
      return () => cancelIdleCallback(handle);
    }
    const handle = setTimeout(prefetch, 0);
    return () => clearTimeout(handle);
  });
</script>

<svelte:head>
  <title>Sorter — AI Photo Sorter</title>
</svelte:head>

<AppHeader />

<main class="mx-auto flex min-h-svh max-w-5xl flex-col gap-6 px-6 py-6">
  <h1 class="sr-only">AI Photo Sorter</h1>
  {#if view.syncNotice}
    <Alert tone="danger" role="status">{view.syncNotice}</Alert>
  {/if}
  <SourcePicker
    disabled={view.sorter.busy}
    pending={view.sorter.pending}
    onFiles={(files) => void app.handleFiles(files)}
    onArchive={(file) => void app.handleArchive(file)}
  />
  <Card padding="sm">
    <Switch
      checked={view.sorter.detectFaces}
      label="Detect people"
      description="Find faces while sorting and keep them on this device for grouping in the library."
      onchange={(next) => app.setDetectFaces(next)}
    />
  </Card>
  <CategoryManager labelsText={view.labelsText} />
  <Card padding="sm">
    <h2 class="text-sm font-medium text-ink">Category insights</h2>
    {#if view.insights.length === 0}
      <p class="mt-1 text-xs text-ink-muted">
        No corrections yet. Move a photo to a different category in Review to see hints here.
      </p>
    {:else}
      <ul class="mt-2 flex flex-col gap-1">
        {#each view.insights as insight (`${insight.from}-${insight.to}`)}
          <li class="flex items-start gap-2 text-xs text-ink-muted">
            <span class="shrink-0 rounded bg-accent-soft px-2 py-1 font-medium text-ink">
              {insight.count}
            </span>
            <span>{insight.suggestion}</span>
          </li>
        {/each}
      </ul>
    {/if}
  </Card>

  <section class="flex min-w-0 flex-col gap-3" aria-label="Sorting results">
    {#if view.sorter.archiveProgress}
      <div class="min-w-0 break-all">
        <ProgressPanel
          label="Sorting archive"
          percent={view.sorter.archivePercent}
          valueNow={view.sorter.archivePercent}
          caption={`${view.sorter.archiveProgress.done} / ${view.sorter.archiveProgress.total || "…"} · ${view.sorter.archiveProgress.current || "reading archive…"}${etaText}`}
        />
      </div>
      {#if view.sorter.detectFaces}
        <p class="text-sm text-ink-muted tabular-nums" role="status">
          Faces: {view.sorter.faces.done} / {view.sorter.faces.total}
          {#if view.sorter.faces.skipped > 0}
            · skipped {view.sorter.faces.skipped}
          {/if}
        </p>
        {#if view.sorter.faces.error}
          <Alert tone="danger" role="status">{view.sorter.faces.error}</Alert>
        {/if}
      {/if}
      {#if view.sorter.archiveRows.length > 0}
        <ArchiveLiveList rows={view.sorter.archiveRows} counts={view.sorter.archiveLiveCounts} />
      {/if}
    {/if}
    {#if view.sorter.archiveResult}
      <ArchiveResultCard result={view.sorter.archiveResult} />
    {/if}
    {#if view.sorter.loadingModel}
      <ProgressPanel
        label="Loading model"
        percent={view.sorter.percent}
        valueNow={view.sorter.percent}
        caption={`model: ${view.sorter.percent}%`}
      />
    {/if}
    {#if view.sorter.failure || view.recordError}
      <Alert tone="danger" role="alert">{view.sorter.failure ?? view.recordError}</Alert>
    {/if}
    {#if shareNotice !== null}
      <p class="text-sm text-ink-muted" role="status">{shareNotice}</p>
    {/if}
    {#if
      view.sorter.items.length === 0 &&
      view.sorter.pending === 0 &&
      !view.sorter.failure &&
      !view.recordError &&
      !view.sorter.archiveResult &&
      !view.sorter.archiveProgress
    }
      {#if view.sorter.preparingModel}
        <p class="min-h-10 text-sm text-ink-muted tabular-nums sm:min-h-0" aria-live="off">
          Preparing model: {view.sorter.percent}%
        </p>
      {:else if view.sorter.modelReady}
        <p class="min-h-10 text-sm text-ink-muted sm:min-h-0" role="status">
          Model ready — sorting starts immediately
        </p>
      {:else}
        <p class="min-h-10 text-sm text-ink-muted sm:min-h-0">
          Choose photos or a ZIP archive — the model downloads ~145 MB on first run.
        </p>
      {/if}
    {/if}
    <PhotoList items={view.sorter.items} />
  </section>

  <section id="history" class="scroll-mt-6">
    <HistoryPanel
      runs={view.runs}
      statuses={view.runStatuses}
      busy={view.historyBusy}
      onDelete={(run) => app.deleteRun(run)}
      onDetails={(run) => app.loadDetails(run)}
    />
  </section>
</main>
