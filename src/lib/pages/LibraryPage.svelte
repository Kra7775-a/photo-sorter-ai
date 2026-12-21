<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { getAppContext } from "../app/context";
  import AppHeader from "../components/AppHeader.svelte";
  import { createDuplicateSearch } from "../library/duplicate-search";
  import { captureYear, clusterDuplicates, filterLibrary, groupByDay } from "../library/grouping";
  import Alert from "../ui/Alert.svelte";
  import Badge from "../ui/Badge.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";

  const { app } = getAppContext();
  type Photo = Awaited<ReturnType<typeof app.loadLibrary>>[number];
  type Mode = "all" | "search" | "similar";

  const ALL = "all";

  let query = $state("");
  let photos = $state.raw<Photo[]>([]);
  let shown = $state.raw<Photo[]>([]);
  let mode = $state<Mode>("all");
  let contextLabel = $state("");
  let loading = $state(true);
  let error = $state<string | null>(null);
  let previews = $state.raw<Record<string, string>>({});
  let yearFilter = $state(ALL);
  let cameraFilter = $state(ALL);
  let duplicatesOnly = $state(false);
  let duplicates = $state.raw<ReadonlyMap<string, string>>(new Map());
  let checkingDuplicates = $state(false);
  let duplicateRun = 0;

  const duplicateSearch = createDuplicateSearch();

  // Filter options come from the whole index, not from the current results.
  const years = $derived(
    [...new Set(photos.map(captureYear).filter((year): year is number => year !== undefined))].sort(
      (a, b) => b - a,
    ),
  );
  const cameras = $derived(
    [
      ...new Set(
        photos
          .map((photo) => photo.camera)
          .filter((camera): camera is string => camera !== undefined && camera !== ""),
      ),
    ].sort(),
  );

  const filtersActive = $derived(yearFilter !== ALL || cameraFilter !== ALL);
  // Filters apply to the timeline and to semantic search / similar results alike.
  const visible = $derived(
    filterLibrary(shown, {
      year: yearFilter === ALL ? undefined : Number(yearFilter),
      camera: cameraFilter === ALL ? undefined : cameraFilter,
    }),
  );
  const groups = $derived(groupByDay(visible));
  const grouped = $derived(mode === "all" && !duplicatesOnly);
  // Only the duplicate view pays for the O(n²) comparison, and only over the
  // currently visible records, so search and the year/camera filters still apply.
  const clusters = $derived(duplicatesOnly ? clusterDuplicates(visible, duplicates) : []);
  const duplicatePhotoCount = $derived(
    clusters.reduce((total, cluster) => total + cluster.photos.length, 0),
  );
  const emptyLibrary = $derived(!loading && mode === "all" && photos.length === 0);
  const noneVisible = $derived(!loading && !emptyLibrary && visible.length === 0);
  const emptyMessage = $derived(
    shown.length === 0
      ? mode === "similar"
        ? "No similar photos were found."
        : mode === "search"
          ? `No photos matched “${query.trim()}”. Try a different phrase.`
          : "No photos to show."
      : "No photos match the selected year and camera.",
  );

  const deskLink =
    "inline-flex min-h-11 items-center rounded text-sm font-medium text-accent underline underline-offset-4 outline-none transition-colors hover:text-accent-strong focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const searchInput =
    "mt-2 h-11 w-full min-w-0 rounded-md border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-muted hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const filterSelect =
    "mt-2 h-11 min-w-40 rounded-md border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const photoGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";
  const thumbAttrs = {
    alt: "",
    loading: "lazy" as const,
    decoding: "async" as const,
    class: "aspect-square w-full rounded object-cover",
  };

  // Object URLs are cached per photo id: a filter change keeps the URLs of
  // cards that stay visible and revokes only the ones that left the view.
  const urlCache = new Map<string, string>();

  $effect(() => {
    const wanted = new Set<string>();

    for (const photo of visible) {
      if (photo.thumbnail === undefined) {
        continue;
      }
      wanted.add(photo.id);
      if (!urlCache.has(photo.id)) {
        urlCache.set(photo.id, URL.createObjectURL(photo.thumbnail));
      }
    }
    for (const [id, url] of urlCache) {
      if (!wanted.has(id)) {
        URL.revokeObjectURL(url);
        urlCache.delete(id);
      }
    }

    previews = Object.fromEntries(urlCache);
  });

  // Detection runs in a worker; only the latest visible set may land in state.
  $effect(() => {
    const records = visible;

    duplicateRun += 1;
    const run = duplicateRun;

    if (!duplicatesOnly) {
      checkingDuplicates = false;
      duplicates = new Map();
      return;
    }

    checkingDuplicates = true;

    void duplicateSearch.run(records).then(
      (found) => {
        if (run !== duplicateRun) {
          return;
        }
        duplicates = found;
        checkingDuplicates = false;
      },
      (error_: unknown) => {
        if (
          run !== duplicateRun ||
          (error_ instanceof Error && error_.message === "Duplicate search disposed")
        ) {
          return;
        }
        error = failure(error_);
        duplicates = new Map();
        checkingDuplicates = false;
      },
    );
  });

  onMount(() => {
    void showAll();
  });

  onDestroy(() => {
    duplicateSearch.dispose();
    for (const url of urlCache.values()) {
      URL.revokeObjectURL(url);
    }
    urlCache.clear();
  });

  function failure(error_: unknown): string {
    return `Could not search the library: ${error_ instanceof Error ? error_.message : String(error_)}`;
  }

  async function showAll(): Promise<void> {
    loading = true;
    error = null;
    try {
      photos = await app.loadLibrary();
      shown = photos;
      mode = "all";
      contextLabel = "";
    } catch (error_) {
      error = failure(error_);
      shown = [];
    } finally {
      loading = false;
    }
  }

  async function search(): Promise<void> {
    const text = query.trim();
    if (text === "") {
      await showAll();
      return;
    }

    loading = true;
    error = null;
    try {
      shown = await app.searchLibrary(text);
      mode = "search";
      contextLabel = `Results for “${text}”`;
    } catch (error_) {
      error = failure(error_);
      shown = [];
      mode = "search";
    } finally {
      loading = false;
    }
  }

  async function findSimilarTo(photo: Photo): Promise<void> {
    loading = true;
    error = null;
    try {
      shown = await app.findSimilarPhotos(photo.id);
      mode = "similar";
      contextLabel = `Similar to ${photo.source}`;
    } catch (error_) {
      error = failure(error_);
      shown = [];
      mode = "similar";
    } finally {
      loading = false;
    }
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    void search();
  }

  function clearFilters(): void {
    yearFilter = ALL;
    cameraFilter = ALL;
  }

  function toggleDuplicates(): void {
    duplicatesOnly = !duplicatesOnly;
  }

  const reset = () => void showAll();
</script>

<svelte:head>
  <title>Library — AI Photo Sorter</title>
</svelte:head>

<AppHeader />

<main class="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-8 px-6 py-10 sm:py-12">
  {#snippet thumb(photo: Photo)}
    {#if previews[photo.id] !== undefined}
      <img src={previews[photo.id]} {...thumbAttrs} />
    {:else}
      <div
        class="flex aspect-square w-full items-center justify-center rounded bg-accent-soft text-xs text-ink-muted"
      >
        No thumbnail
      </div>
    {/if}
  {/snippet}

  {#snippet photoCard(photo: Photo)}
    <li class="library-card flex min-w-0 flex-col rounded-md border border-line bg-panel p-3">
      {@render thumb(photo)}
      <span class="mt-2 block min-w-0 truncate text-sm font-medium text-ink" title={photo.source}
        >{photo.source}</span
      >
      <span class="mt-1 block min-w-0 truncate text-xs text-ink-muted tabular-nums">
        {photo.category ?? "uncategorized"} · {(photo.score * 100).toFixed(1)}%
      </span>
      <div class="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
        <Button variant="soft" size="md" class="min-h-11" onclick={() => void findSimilarTo(photo)}
          >Find similar</Button
        >
        {#if photo.status === "review"}
          <a href="/review" class={deskLink}>Open in Review</a>
        {/if}
      </div>
    </li>
  {/snippet}

  {#snippet duplicateCard(photo: Photo)}
    <li class="library-card flex min-w-0 flex-col rounded-md border border-line bg-panel p-3">
      {@render thumb(photo)}
      <span class="mt-2 block min-w-0 truncate text-sm font-medium text-ink" title={photo.source}
        >{photo.source}</span
      >
    </li>
  {/snippet}

  <header class="border-b border-line pb-6">
    <h1 class="font-display text-4xl leading-tight font-medium text-ink sm:text-5xl">
      Search your photo library
    </h1>
    <p class="mt-3 max-w-2xl text-sm leading-relaxed text-ink-muted">
      Find photos by meaning across every sorted archive, then jump to similar ones. All of it stays
      in this browser.
    </p>
  </header>

  {#if error !== null}
    <Alert tone="danger" role="alert">{error}</Alert>
  {/if}

  {#if loading}
    <Card padding="sm"><p class="text-sm text-ink-muted">Loading local library…</p></Card>
  {:else if emptyLibrary}
    <Card padding="sm">
      <p class="text-sm leading-relaxed text-ink-muted">
        No indexed photos yet. Sort a ZIP first — every sorted photo is indexed here for offline
        search.
      </p>
      <a href="/app" class={deskLink}>Go to Sorter</a>
    </Card>
  {:else}
    <form class="flex flex-wrap items-end gap-3" onsubmit={submit}>
      <label class="min-w-0 flex-1">
        <span class="block text-sm font-medium text-ink">Search by meaning</span>
        <input
          type="search"
          bind:value={query}
          placeholder="e.g. a sunset over the sea"
          class={searchInput}
        />
      </label>
      <Button type="submit" size="md" class="min-h-11" disabled={query.trim() === ""}>Search</Button
      >
      {#if mode !== "all"}
        <Button type="button" variant="ghost" size="md" class="min-h-11" onclick={reset}
          >Show all</Button
        >
      {/if}
    </form>

    <div class="flex flex-wrap items-end gap-3">
      <label class="min-w-0">
        <span class="block text-sm font-medium text-ink">Year</span>
        <select bind:value={yearFilter} class={filterSelect}>
          <option value={ALL}>All years</option>
          {#each years as year (year)}
            <option value={String(year)}>{year}</option>
          {/each}
        </select>
      </label>
      <label class="min-w-0">
        <span class="block text-sm font-medium text-ink">Camera</span>
        <select bind:value={cameraFilter} class={filterSelect}>
          <option value={ALL}>All cameras</option>
          {#each cameras as camera (camera)}
            <option value={camera}>{camera}</option>
          {/each}
        </select>
      </label>
      {#if filtersActive}
        <Button variant="ghost" size="md" class="min-h-11" onclick={clearFilters}
          >Clear filters</Button
        >
      {/if}
      <button
        type="button"
        class={`inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
          duplicatesOnly
            ? "bg-accent-soft text-ink hover:bg-accent-line"
            : "text-accent hover:bg-accent-soft"
        }`}
        aria-pressed={duplicatesOnly}
        onclick={toggleDuplicates}
      >
        Duplicates
      </button>
    </div>

    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
      {#if mode !== "all"}
        <Badge tone="accent" size="md">{contextLabel}</Badge>
      {/if}
      <p class="text-xs text-ink-muted tabular-nums">
        {#if duplicatesOnly}
          {#if !checkingDuplicates}
            {clusters.length}
            {clusters.length === 1 ? "group" : "groups"} · {duplicatePhotoCount}
            {duplicatePhotoCount === 1 ? "photo" : "photos"}
          {/if}
        {:else}
          {visible.length}
          {visible.length === 1 ? "photo" : "photos"}
        {/if}
      </p>
    </div>

    {#if noneVisible}
      <Card padding="sm">
        <p class="text-sm leading-relaxed text-ink-muted">{emptyMessage}</p>
        <div class="mt-3 flex flex-wrap gap-2">
          {#if filtersActive}
            <Button variant="soft" size="md" class="min-h-11" onclick={clearFilters}
              >Clear filters</Button
            >
          {/if}
          {#if mode !== "all"}
            <Button variant="ghost" size="md" class="min-h-11" onclick={reset}
              >Show all photos</Button
            >
          {/if}
        </div>
      </Card>
    {:else if duplicatesOnly}
      {#if checkingDuplicates}
        <Card padding="sm">
          <p class="text-sm leading-relaxed text-ink-muted" role="status">
            Checking for duplicates…
          </p>
        </Card>
      {:else if clusters.length === 0}
        <Card padding="sm">
          <p class="text-sm leading-relaxed text-ink-muted">
            No duplicate photos found. Photos that look alike will be grouped here.
          </p>
        </Card>
      {:else}
        <div class="flex flex-col gap-8">
          {#each clusters as cluster, index (cluster.id)}
            <section class="flex flex-col gap-3" aria-labelledby={`duplicate-${index}`}>
              <h2
                id={`duplicate-${index}`}
                class="font-display text-lg leading-snug font-medium text-ink"
              >
                {cluster.photos.length} similar photos
              </h2>
              <ul class={photoGrid}>
                {#each cluster.photos as photo (photo.id)}
                  {@render duplicateCard(photo)}
                {/each}
              </ul>
            </section>
          {/each}
        </div>
      {/if}
    {:else if grouped}
      <div class="flex flex-col gap-8">
        {#each groups as group (group.key)}
          <section class="flex flex-col gap-3" aria-labelledby={`day-${group.key}`}>
            <h2
              id={`day-${group.key}`}
              class="font-display text-lg leading-snug font-medium text-ink"
            >
              {group.label}
            </h2>
            <ul class={photoGrid}>
              {#each group.photos as photo (photo.id)}
                {@render photoCard(photo)}
              {/each}
            </ul>
          </section>
        {/each}
      </div>
    {:else}
      <ul class={photoGrid}>
        {#each visible as photo (photo.id)}
          {@render photoCard(photo)}
        {/each}
      </ul>
    {/if}
  {/if}
</main>
