<script lang="ts">
  import SiteHeader from "../components/SiteHeader.svelte";
  import Icon from "../ui/Icon.svelte";

  const primaryCta =
    "inline-flex h-11 items-center justify-center rounded-md bg-accent px-5 font-medium text-on-accent outline-none transition-colors hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const textLink =
    "inline-flex rounded text-sm font-medium text-accent outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-focus";

  const steps = [
    {
      title: "Pick a source.",
      copy: "Choose photos from your device or drop a ZIP archive into the sorter.",
    },
    {
      title: "Review the categories.",
      copy: "The default English labels are a starting point; replace them with your own.",
    },
    {
      title: "Let the model work.",
      copy: "The first run downloads about 145 MB and caches it in your browser; later runs are much faster.",
    },
    {
      title: "Take the result.",
      copy: "Browse the matches or download a sorted ZIP with a report. Local history stays in this browser.",
    },
  ];

  const features = [
    {
      icon: "photos" as const,
      title: "Local by default",
      copy: "The model runs in a Web Worker on your machine. Images are never uploaded anywhere.",
    },
    {
      icon: "brand" as const,
      title: "Categories you control",
      copy: "Enter English labels, one per line. Each one is matched with a short photo prompt, and you can edit the list at any time.",
    },
    {
      icon: "archive" as const,
      title: "ZIP in, ZIP out",
      copy: "Sort a whole archive in one pass: category folders, duplicate-safe names and a CSV report.",
    },
  ];
</script>

<svelte:head>
  <title>AI Photo Sorter — photos stay on your device</title>
  <meta
    name="description"
    content="Sort photos and ZIP archives locally with MobileCLIP. No account required, no photos uploaded."
  />
</svelte:head>

<SiteHeader />

<main class="mx-auto flex w-full max-w-6xl flex-col gap-14 px-6 pt-10 pb-16 sm:pt-14">
  <section
    class="hero-enter grid items-center gap-8 lg:grid-cols-12 lg:gap-10"
    data-enter
    aria-labelledby="landing-title"
  >
    <div class="flex flex-col items-start gap-5 lg:col-span-5">
      <h1
        id="landing-title"
        class="font-display text-4xl leading-tight font-medium tracking-tight text-ink sm:text-5xl"
      >
        Photos stay on your device
      </h1>
      <p class="max-w-md text-base leading-relaxed text-ink-muted">
        Sort photos and ZIP archives with a local AI model. No account, no uploads — the optional
        server is only for metadata sync you turn on yourself.
      </p>
      <a href="/app" class={primaryCta}>Try without account</a>
    </div>

    <div class="min-w-0 lg:col-span-7">
      <img
        src="/app-preview.png"
        alt="The sorter with editable categories and a ZIP source picker"
        class="w-full rounded-md border border-line bg-panel"
        width="1024"
        height="980"
      />
    </div>
  </section>

  <section
    class="grid gap-5 border-t border-line pt-8 sm:grid-cols-12"
    aria-labelledby="features-title"
  >
    <h2 id="features-title" class="font-display text-2xl font-medium text-ink sm:col-span-4">
      What the sorter does
    </h2>
    <div class="grid gap-5 sm:col-span-8 sm:grid-cols-3 sm:gap-6">
      {#each features as feature (feature.title)}
        <div class="min-w-0 border-t border-line pt-4">
          <Icon name={feature.icon} size={22} />
          <h3 class="mt-3 text-lg font-medium text-ink">{feature.title}</h3>
          <p class="mt-2 text-sm leading-relaxed text-ink-muted">{feature.copy}</p>
        </div>
      {/each}
    </div>
  </section>

  <section
    id="how"
    class="grid scroll-mt-6 gap-5 border-t border-line pt-8 sm:grid-cols-12"
    aria-labelledby="how-title"
  >
    <h2 id="how-title" class="font-display text-2xl font-medium text-ink sm:col-span-4">
      How it works
    </h2>
    <ol class="flex flex-col sm:col-span-8">
      {#each steps as step, index (step.title)}
        <li
          class="grid grid-cols-[2rem_1fr] gap-3 border-t border-line py-4 text-sm leading-relaxed text-ink-muted sm:grid-cols-[3rem_1fr]"
        >
          <span class="text-xs text-ink-muted tabular-nums sm:text-sm"
            >{String(index + 1).padStart(2, "0")}</span
          >
          <p><span class="font-medium text-ink">{step.title}</span> {step.copy}</p>
        </li>
      {/each}
    </ol>
  </section>

  <section
    class="grid gap-5 border-t border-line pt-8 sm:grid-cols-12"
    aria-labelledby="privacy-title"
  >
    <h2 id="privacy-title" class="font-display text-2xl font-medium text-ink sm:col-span-4">
      Your privacy
    </h2>
    <div class="flex flex-col items-start gap-4 sm:col-span-8">
      <p class="max-w-2xl font-display text-3xl leading-snug font-medium text-ink sm:text-4xl">
        Photos never leave your device.
      </p>
      <p class="max-w-xl text-base leading-relaxed text-ink-muted">
        Metadata sync is off by default and stays off until you enable it yourself.
      </p>
      <a href="/privacy" class={textLink}>Read the privacy note</a>
    </div>
  </section>
</main>
