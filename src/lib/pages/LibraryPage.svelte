<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { getAppContext } from "../app/context";
  import AppHeader from "../components/AppHeader.svelte";
  import PersonCard from "../components/PersonCard.svelte";
  import { createPeopleView } from "../faces/people.svelte";
  import { createDuplicateSearch } from "../library/duplicate-search";
  import { eventNames, eventPreviewUrl, peopleByPhoto, undatedPhotos } from "../library/event-view";
  import { groupByEvent, type LibraryEvent } from "../library/events";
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
  let viewMode = $state<"days" | "events">("days");
  let selectedEvent = $state<LibraryEvent | null>(null);

  const duplicateSearch = createDuplicateSearch();
  const peopleView = createPeopleView(() => photos);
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

  const photosById = $derived(new Map(photos.map((photo) => [photo.id, photo])));

  const filtersActive = $derived(
    yearFilter !== ALL || cameraFilter !== ALL || peopleView.selected.length > 0,
  );
  // Filters apply to the timeline and to semantic search / similar results alike.
  const filtered = $derived(
    filterLibrary(shown, {
      year: yearFilter === ALL ? undefined : Number(yearFilter),
      camera: cameraFilter === ALL ? undefined : cameraFilter,
    }),
  );
  // Person chips narrow the year/camera result further, so search stays combined.
  const visible = $derived(
    peopleView.selected.length === 0
      ? filtered
      : filtered.filter((photo) => peopleView.photoIds.has(photo.id)),
  );

  const groups = $derived(groupByDay(visible));
  const events = $derived(groupByEvent(visible));
  const undated = $derived(undatedPhotos(visible));
  const peopleByPhotoId = $derived(peopleByPhoto(peopleView.named));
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
      : "No photos match the selected filters.",
  );

  const deskLink =
    "inline-flex min-h-11 items-center rounded text-sm font-medium text-accent underline underline-offset-4 outline-none transition-colors hover:text-accent-strong focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const searchInput =
    "mt-2 h-11 w-full min-w-0 rounded-md border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-muted hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const filterSelect =
    "mt-2 h-11 min-w-40 rounded-md border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const photoGrid = "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4";
  const toggleClass = (active: boolean): string =>
    `inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
      active ? "bg-accent-soft text-ink hover:bg-accent-line" : "text-accent hover:bg-accent-soft"
    }`;
  const chipClass = (active: boolean): string =>
    `inline-flex min-h-11 items-center rounded-md border px-3 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas ${
      active
        ? "border-accent-line bg-accent-soft text-ink"
        : "border-line bg-panel text-ink-muted hover:border-accent-line hover:text-ink"
    }`;
  const thumbAttrs = {
    alt: "",
    loading: "lazy" as const,
    decoding: "async" as const,
    class: "aspect-square w-full rounded object-cover",
  };

  // Object URLs are cached per photo id: a filter change keeps the URLs of
  // cards that stay visible and revokes only the ones that left the view.
  // Person representatives share the cache so one photo never gets two URLs.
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
    for (const id of peopleView.previewIds) {
      const thumbnail = photosById.get(id)?.thumbnail;
      if (thumbnail === undefined) {
        continue;
      }
      wanted.add(id);
      if (!urlCache.has(id)) {
        urlCache.set(id, URL.createObjectURL(thumbnail));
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

  // A filter change can remove the open event; fall back to the card list.
  $effect(() => {
    const current = selectedEvent;
    if (current !== null && !events.some((event) => event.key === current.key)) {
      selectedEvent = null;
    }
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
    peopleView.dispose();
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
    peopleView.clearSelection();
  }

  function toggleEvents(): void {
    viewMode = viewMode === "events" ? "days" : "events";
    duplicatesOnly = false;
    selectedEvent = null;
  }

  function toggleDuplicates(): void {
    duplicatesOnly = !duplicatesOnly;
    if (duplicatesOnly) {
      viewMode = "days";
      selectedEvent = null;
    }
  }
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
      <span class="mt-2 block min-w-0 truncate text-sm font-medium text-ink" title={photo.source}>
        {photo.source}
      </span>
      <span class="mt-1 block min-w-0 truncate text-xs text-ink-muted tabular-nums">
        {photo.category ?? "uncategorized"} · {(photo.score * 100).toFixed(1)}%
      </span>
      <div class="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
        <Button variant="soft" size="md" class="min-h-11" onclick={() => void findSimilarTo(photo)}>
          Find similar
        </Button>
        {#if photo.status === "review"}
          <a href="/review" class={deskLink}>Open in Review</a>
        {/if}
      </div>
    </li>
  {/snippet}

  {#snippet duplicateCard(photo: Photo)}
    <li class="library-card flex min-w-0 flex-col rounded-md border border-line bg-panel p-3">
      {@render thumb(photo)}
      <span class="mt-2 block min-w-0 truncate text-sm font-medium text-ink" title={photo.source}>
        {photo.source}
      </span>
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
      <Button type="submit" size="md" class="min-h-11" disabled={query.trim() === ""}>
        Search
      </Button>
      {#if mode !== "all"}
        <Button
          type="button"
          variant="ghost"
          size="md"
          class="min-h-11"
          onclick={() => void showAll()}
        >
          Show all
        </Button>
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
        <Button variant="ghost" size="md" class="min-h-11" onclick={clearFilters}>
          Clear filters
        </Button>
      {/if}
      <button
        type="button"
        class={toggleClass(duplicatesOnly)}
        aria-pressed={duplicatesOnly}
        onclick={toggleDuplicates}
      >
        Duplicates
      </button>
      <button
        type="button"
        class={toggleClass(viewMode === "events")}
        aria-pressed={viewMode === "events"}
        onclick={toggleEvents}
      >
        Events
      </button>
      <button
        type="button"
        class={toggleClass(peopleView.enabled)}
        aria-pressed={peopleView.enabled}
        onclick={() => peopleView.toggle()}
      >
        People
      </button>
    </div>

    {#if peopleView.enabled}
      <section class="flex flex-col gap-4" aria-labelledby="people-heading">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 id="people-heading" class="font-display text-lg leading-snug font-medium text-ink">
            People
          </h2>
          {#if peopleView.selected.length > 0}
            <Button
              variant="ghost"
              size="md"
              class="min-h-11"
              onclick={() => peopleView.clearSelection()}
            >
              Clear people
            </Button>
          {/if}
        </div>

        {#if peopleView.clustering}
          <Card padding="sm">
            <p class="text-sm leading-relaxed text-ink-muted" role="status">Grouping faces…</p>
          </Card>
        {:else if peopleView.error !== null}
          <Alert tone="danger" role="alert">{peopleView.error}</Alert>
        {:else if peopleView.groups.length === 0}
          <Card padding="sm">
            <p class="text-sm leading-relaxed text-ink-muted">
              No faces found yet. Turn on “Detect people” before sorting a ZIP and faces will be
              grouped here.
            </p>
          </Card>
        {:else}
          {#if peopleView.named.length > 0}
            <div class="flex flex-wrap gap-2" role="group" aria-label="Filter by person">
              {#each peopleView.named as person (person.id)}
                <button
                  type="button"
                  class={chipClass(peopleView.selected.includes(person.id))}
                  aria-pressed={peopleView.selected.includes(person.id)}
                  onclick={() => peopleView.togglePerson(person.id)}
                >
                  {person.name}
                </button>
              {/each}
            </div>
          {/if}

          <ul class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {#each peopleView.groups as group (group.key)}
              <li class="min-w-0">
                <PersonCard
                  label={group.label}
                  faceCount={group.faceCount}
                  photoCount={group.photoIds.length}
                  previewUrl={peopleView.preview(group, previews)}
                  name={group.person?.name ?? ""}
                  targets={peopleView.targets(group)}
                  onName={(name) => void peopleView.rename(group, name)}
                  onMerge={(targetId) => void peopleView.merge(group, targetId)}
                  onDelete={() => void peopleView.remove(group)}
                />
              </li>
            {/each}
          </ul>
        {/if}
      </section>
    {/if}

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
            <Button variant="soft" size="md" class="min-h-11" onclick={clearFilters}>
              Clear filters
            </Button>
          {/if}
          {#if mode !== "all"}
            <Button variant="ghost" size="md" class="min-h-11" onclick={() => void showAll()}>
              Show all photos
            </Button>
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
    {:else if viewMode === "events"}
      {#if selectedEvent !== null}
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-display text-lg leading-snug font-medium text-ink">
            {selectedEvent.label}
          </h2>
          <Button variant="soft" size="md" class="min-h-11" onclick={() => (selectedEvent = null)}>
            All events
          </Button>
        </div>
        <ul class={photoGrid}>
          {#each selectedEvent.photos as photo (photo.id)}
            {@render photoCard(photo)}
          {/each}
        </ul>
      {:else if events.length === 0 && undated.length === 0}
        <Card padding="sm">
          <p class="text-sm leading-relaxed text-ink-muted">
            No dated photos to group into events.
          </p>
        </Card>
      {:else}
        <div class="flex flex-col gap-4">
          {#if events.length === 0}
            <p class="text-sm leading-relaxed text-ink-muted">
              Photos without a capture date aren't grouped into events.
            </p>
          {/if}
          {#each events as event (event.key)}
            <section
              class="flex flex-wrap items-start gap-4 rounded-md border border-line bg-panel p-4"
              aria-labelledby={`event-${event.key}`}
            >
              {#if eventPreviewUrl(event, previews) !== undefined}
                <div class="w-24 shrink-0">
                  <img src={eventPreviewUrl(event, previews)} {...thumbAttrs} />
                </div>
              {/if}
              <div class="flex min-w-0 flex-1 flex-col gap-3">
                <div class="flex flex-wrap items-start justify-between gap-3">
                  <h2
                    id={`event-${event.key}`}
                    class="font-display text-lg leading-snug font-medium text-ink"
                  >
                    {event.label}
                  </h2>
                  <Button
                    variant="soft"
                    size="md"
                    class="min-h-11"
                    onclick={() => (selectedEvent = event)}
                  >
                    Open event
                  </Button>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <Badge tone="neutral" size="sm">
                    {event.photos.length} {event.photos.length === 1 ? "photo" : "photos"}
                  </Badge>
                  {#each eventNames(event, peopleByPhotoId) as name (name)}
                    <Badge tone="accent" size="sm">{name}</Badge>
                  {/each}
                </div>
              </div>
            </section>
          {/each}
          {#if undated.length > 0}
            <section class="flex flex-col gap-3" aria-labelledby="undated-heading">
              <h2
                id="undated-heading"
                class="font-display text-lg leading-snug font-medium text-ink"
              >
                Undated
              </h2>
              <ul class={photoGrid}>
                {#each undated as photo (photo.id)}
                  {@render photoCard(photo)}
                {/each}
              </ul>
            </section>
          {/if}
        </div>
      {/if}
    {:else if mode === "all" && !duplicatesOnly}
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
