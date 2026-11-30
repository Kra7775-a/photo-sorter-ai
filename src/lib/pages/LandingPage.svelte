<script lang="ts">
  import SiteHeader from "../components/SiteHeader.svelte";
  import Card from "../ui/Card.svelte";
  import Icon from "../ui/Icon.svelte";

  const primaryCta =
    "inline-flex h-11 items-center justify-center rounded-lg bg-accent px-5 font-medium text-on-accent outline-none transition hover:-translate-y-0.5 hover:bg-accent-strong active:translate-y-0 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const secondaryCta =
    "inline-flex h-11 items-center justify-center rounded-lg border border-accent-line px-5 font-medium text-accent outline-none transition hover:-translate-y-0.5 hover:bg-accent-soft active:translate-y-0 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const textLink =
    "inline-flex rounded text-sm font-medium text-accent outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-focus";

  const defaultLabels = [
    "people",
    "food",
    "animals",
    "nature",
    "documents",
    "screenshots",
    "transport",
  ];
  const archiveTree = ["people/", "food/", "report.csv"];
</script>

<svelte:head>
  <title>AI Photo Sorter — photos stay on your device</title>
  <meta
    name="description"
    content="Sort photos and ZIP archives locally with MobileCLIP. No account required, no photos uploaded."
  />
</svelte:head>

<SiteHeader />

<main class="mx-auto flex w-full max-w-5xl flex-col gap-24 px-6 pt-12 pb-24 sm:pt-16">
  <section
    class="hero-enter grid items-start gap-12 lg:min-h-[calc(100svh-11rem)] lg:grid-cols-12 lg:gap-8"
    data-enter
    aria-labelledby="landing-title"
  >
    <div class="flex flex-col items-start gap-6 lg:col-span-5">
      <p class="text-sm font-medium text-accent">Runs in your browser</p>
      <h1
        id="landing-title"
        class="text-4xl leading-tight font-semibold tracking-tight text-ink sm:text-5xl"
      >
        Photos stay on your device
      </h1>
      <p class="max-w-xl text-base leading-relaxed text-ink-muted sm:text-lg">
        Sort photos and ZIP archives with a local AI model. No account, no uploads — the optional
        server is only for metadata sync you turn on yourself.
      </p>
      <div class="flex flex-wrap items-center gap-3">
        <a href="/app" class={primaryCta}>Try without account</a>
        <a href="/sign-in" class={secondaryCta}>Sign in</a>
      </div>
    </div>

    <!-- A still of the real sorter UI: the categories field, the source picker and the ZIP it writes. -->
    <div
      class="rounded-xl border border-line bg-panel p-4 sm:p-5 lg:col-span-7 lg:min-h-[28rem]"
      role="img"
      aria-label="The sorter: English categories, a photo or ZIP source, and a sorted ZIP with a report"
    >
      <div class="mb-4 flex items-center justify-between gap-3">
        <span class="inline-flex items-center gap-2 text-sm font-medium text-ink">
          <Icon name="brand" size={18} />
          AI Photo Sorter
        </span>
        <span class="rounded-md bg-accent-soft px-2 py-1 text-xs font-medium text-ink">Local</span>
      </div>
      <div class="grid gap-3 sm:grid-cols-3 lg:min-h-96">
        <div class="rounded-lg border border-line bg-canvas p-4">
          <p class="text-xs font-medium text-ink lg:text-sm">Categories — one per line</p>
          <ul class="mt-3 flex flex-col">
            {#each defaultLabels as label (label)}
              <li
                class="border-t border-line py-1.5 font-mono text-xs text-ink-muted first:border-t-0 lg:py-2 lg:text-sm"
              >
                {label}
              </li>
            {/each}
          </ul>
        </div>
        <div class="flex flex-col rounded-lg border border-line bg-canvas p-4">
          <p class="text-xs font-medium text-ink lg:text-sm">Source</p>
          <div class="mt-3 flex flex-col gap-2">
            <p
              class="inline-flex items-center gap-2 rounded-md border border-line px-2 py-2 text-xs text-ink-muted lg:text-sm"
            >
              <Icon name="photos" size={16} /> Individual photos
            </p>
            <p
              class="inline-flex items-center gap-2 rounded-md border border-line px-2 py-2 text-xs text-ink-muted lg:text-sm"
            >
              <Icon name="archive" size={16} /> Or a ZIP archive
            </p>
          </div>
          <p class="mt-auto border-t border-line pt-3 text-xs text-ink-muted lg:text-sm">
            photos.zip
          </p>
        </div>
        <div class="flex flex-col rounded-lg border border-line bg-canvas p-4">
          <p class="text-xs font-medium text-ink lg:text-sm">photos-sorted.zip</p>
          <ul class="mt-3 flex flex-col">
            {#each archiveTree as entry (entry)}
              <li
                class="border-t border-line py-1.5 font-mono text-xs text-ink-muted first:border-t-0 lg:py-2 lg:text-sm"
              >
                {entry}
              </li>
            {/each}
          </ul>
          <p class="mt-auto border-t border-line pt-3 text-xs text-ink lg:text-sm">
            Download photos-sorted.zip
          </p>
        </div>
      </div>
    </div>
  </section>

  <section class="flex flex-col gap-8" aria-labelledby="features-title">
    <h2 id="features-title" class="text-2xl font-semibold tracking-tight text-ink">
      What the sorter does
    </h2>
    <div class="grid gap-4 sm:grid-cols-3">
      <Card>
        <Icon name="photos" size={24} />
        <h3 class="mt-4 text-base font-semibold text-ink">Local by default</h3>
        <p class="mt-2 text-base leading-relaxed text-ink-muted">
          The model runs in a Web Worker on your machine. Images are never uploaded anywhere.
        </p>
      </Card>
      <Card>
        <Icon name="brand" size={24} />
        <h3 class="mt-4 text-base font-semibold text-ink">Categories you control</h3>
        <p class="mt-2 text-base leading-relaxed text-ink-muted">
          Enter English labels, one per line. Each one is matched with a short photo prompt, and you
          can edit the list at any time.
        </p>
      </Card>
      <Card>
        <Icon name="archive" size={24} />
        <h3 class="mt-4 text-base font-semibold text-ink">ZIP in, ZIP out</h3>
        <p class="mt-2 text-base leading-relaxed text-ink-muted">
          Sort a whole archive in one pass: category folders, duplicate-safe names and a CSV report.
        </p>
      </Card>
    </div>
  </section>

  <section id="how" class="grid scroll-mt-6 gap-8 sm:grid-cols-12" aria-labelledby="how-title">
    <h2 id="how-title" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      How it works
    </h2>
    <ol class="flex flex-col sm:col-span-8">
      <li class="border-t border-line py-5 text-base leading-relaxed text-ink-muted">
        <span class="font-semibold text-ink">Pick a source.</span> Choose photos from your device or drop
        a ZIP archive into the sorter.
      </li>
      <li class="border-t border-line py-5 text-base leading-relaxed text-ink-muted">
        <span class="font-semibold text-ink">Review the categories.</span> The default English labels
        are a starting point; replace them with your own.
      </li>
      <li class="border-t border-line py-5 text-base leading-relaxed text-ink-muted">
        <span class="font-semibold text-ink">Let the model work.</span> The first run downloads about
        145 MB and caches it in your browser; later runs are much faster.
      </li>
      <li class="border-t border-line py-5 text-base leading-relaxed text-ink-muted">
        <span class="font-semibold text-ink">Take the result.</span> Browse the matches or download a
        sorted ZIP with a report. Local history stays in this browser.
      </li>
    </ol>
  </section>

  <section class="grid gap-8 sm:grid-cols-12" aria-labelledby="privacy-title">
    <h2 id="privacy-title" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      Your privacy
    </h2>
    <div class="flex flex-col items-start gap-4 sm:col-span-8">
      <p class="text-3xl leading-snug font-medium tracking-tight text-ink sm:text-4xl">
        Photos never leave your device.
      </p>
      <p class="text-base leading-relaxed text-ink-muted">
        Metadata sync is off by default and stays off until you enable it yourself.
      </p>
      <a href="/privacy" class={textLink}>Read the privacy note</a>
    </div>
  </section>
</main>

<style>
  .hero-enter {
    animation: hero-in 650ms cubic-bezier(0.22, 1, 0.36, 1) both;
  }

  @keyframes hero-in {
    from {
      opacity: 0;
      transform: translateY(14px);
    }
    to {
      opacity: 1;
      transform: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .hero-enter {
      animation: none;
    }
  }
</style>
