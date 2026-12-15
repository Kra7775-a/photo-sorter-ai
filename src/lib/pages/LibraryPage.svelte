<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { getAppContext } from "../app/context";
  import AppHeader from "../components/AppHeader.svelte";
  import Alert from "../ui/Alert.svelte";
  import Badge from "../ui/Badge.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";

  const { app } = getAppContext();
  type Photo = Awaited<ReturnType<typeof app.loadLibrary>>[number];
  type Mode = "all" | "search" | "similar";

  let query = $state("");
  let photos = $state.raw<Photo[]>([]);
  let shown = $state.raw<Photo[]>([]);
  let mode = $state<Mode>("all");
  let contextLabel = $state("");
  let loading = $state(true);
  let error = $state<string | null>(null);
  let previews = $state.raw<Record<string, string>>({});

  const emptyLibrary = $derived(!loading && mode === "all" && photos.length === 0);
  const noMatch = $derived(!loading && shown.length === 0 && mode !== "all");

  const deskLink =
    "inline-flex min-h-11 items-center rounded text-sm font-medium text-accent underline underline-offset-4 outline-none transition-colors hover:text-accent-strong focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const searchInput =
    "mt-2 h-11 w-full min-w-0 rounded-md border border-line bg-canvas px-3 text-sm text-ink outline-none transition-colors placeholder:text-ink-muted hover:border-accent-line focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const thumbAttrs = {
    alt: "",
    loading: "lazy" as const,
    decoding: "async" as const,
    class: "aspect-square w-full rounded object-cover",
  };

  // Object URLs belong to the visible cards only; each change revokes the
  // previous batch and unmounting revokes the last one.
  $effect(() => {
    const urls: Record<string, string> = {};

    for (const photo of shown) {
      if (photo.thumbnail !== undefined) {
        urls[photo.id] = URL.createObjectURL(photo.thumbnail);
      }
    }

    previews = urls;

    return () => {
      for (const url of Object.values(urls)) {
        URL.revokeObjectURL(url);
      }
    };
  });

  onMount(() => {
    void showAll();
  });

  onDestroy(() => {
    for (const url of Object.values(previews)) {
      URL.revokeObjectURL(url);
    }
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

  const reset = () => void showAll();
</script>

<svelte:head>
  <title>Library — AI Photo Sorter</title>
</svelte:head>

<AppHeader />

<main class="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-8 px-6 py-10 sm:py-12">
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

    <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
      {#if mode !== "all"}
        <Badge tone="accent" size="md">{contextLabel}</Badge>
      {/if}
      <p class="text-xs text-ink-muted tabular-nums">
        {shown.length}
        {shown.length === 1 ? "photo" : "photos"}
      </p>
    </div>

    {#if noMatch}
      <Card padding="sm">
        <p class="text-sm leading-relaxed text-ink-muted">
          {mode === "similar"
            ? "No similar photos were found."
            : `No photos matched “${query.trim()}”. Try a different phrase.`}
        </p>
        <Button variant="soft" size="md" class="mt-3 min-h-11" onclick={reset}
          >Show all photos</Button
        >
      </Card>
    {:else}
      <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {#each shown as photo (photo.id)}
          <li class="flex min-w-0 flex-col rounded-md border border-line bg-panel p-3">
            {#if previews[photo.id] !== undefined}
              <img src={previews[photo.id]} {...thumbAttrs} />
            {:else}
              <div
                class="flex aspect-square w-full items-center justify-center rounded bg-accent-soft text-xs text-ink-muted"
              >
                No thumbnail
              </div>
            {/if}
            <span
              class="mt-2 block min-w-0 truncate text-sm font-medium text-ink"
              title={photo.source}>{photo.source}</span
            >
            <span class="mt-1 block min-w-0 truncate text-xs text-ink-muted tabular-nums">
              {photo.category ?? "uncategorized"} · {(photo.score * 100).toFixed(1)}%
            </span>
            <div class="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
              <Button
                variant="soft"
                size="md"
                class="min-h-11"
                onclick={() => void findSimilarTo(photo)}>Find similar</Button
              >
              {#if photo.status === "review"}
                <a href="/review" class={deskLink}>Open in Review</a>
              {/if}
            </div>
          </li>
        {/each}
      </ul>
    {/if}
  {/if}
</main>
