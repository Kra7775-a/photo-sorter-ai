<script lang="ts">
  import { getAppContext } from "../app/context";
  import SiteHeader from "../components/SiteHeader.svelte";
  import Icon from "../ui/Icon.svelte";

  const { app } = getAppContext();

  // Loading the model is a download, so it starts only on clear CTA intent.
  function prefetchModel(): void {
    void app.prepareModel().catch(() => undefined);
  }

  const primaryCta =
    "inline-flex h-11 items-center justify-center rounded-md bg-accent px-5 font-medium text-on-accent outline-none transition-colors hover:bg-accent-strong focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
  const textLink =
    "inline-flex rounded text-sm font-medium text-accent outline-none underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-focus";

  const reportHeader =
    "source,archived_name,category,score,margin,candidate,runner_up,status,error";

  const zipTree = [
    "sorted.zip",
    "├── people/",
    "│   ├── portrait.jpg",
    "│   └── portrait (2).jpg",
    "├── review/",
    "│   └── uncertain.jpg",
    "└── report.csv",
  ].join("\n");

  const zipFacts = [
    {
      title: "Category folders",
      copy: "Each label becomes a folder; uncertain photos go to review/.",
    },
    {
      title: "Duplicate-safe names",
      copy: "A repeated file name gets a (2) suffix before its extension.",
    },
    {
      title: "Skipped files are reported",
      copy: "report.csv lists HEIC/TIFF files and images that fail to decode.",
    },
  ];

  const serverFacts = [
    {
      title: "Inference on your device",
      copy: "The model runs in a Web Worker; sorting does not need a server.",
    },
    {
      title: "No photo uploads",
      copy: "Photos stay in your browser. Nothing is uploaded to be sorted.",
    },
    {
      title: "Sync is opt-in",
      copy: "Off by default. When enabled, it sends run metadata and labels, never photos.",
    },
  ];

  const faqs = [
    {
      question: "Why do labels have to be English?",
      answer:
        "MobileCLIP's text encoder understands English only. Labels and their hints stay in English so the model can match them to photos.",
    },
    {
      question: "What downloads on the first run?",
      answer:
        "The browser downloads the MobileCLIP model, about 145 MB, and caches it. Later runs reuse the cached files.",
    },
    {
      question: "Which files are skipped?",
      answer:
        "HEIC and TIFF files, because the browser cannot decode them. report.csv lists non-images and files that fail to decode.",
    },
    {
      question: "Do I need an account?",
      answer:
        "No. You can sort photos and ZIP archives without signing in. You need an account only for optional metadata sync.",
    },
  ];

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
      <a href="/app" class={primaryCta} onpointerenter={prefetchModel} onfocus={prefetchModel}>
        Try without account
      </a>
    </div>

    <div class="min-w-0 lg:col-span-7">
      <img
        src="/app-preview.png"
        alt="The sorter with editable categories and a ZIP source picker"
        class="w-full rounded-md border border-line bg-panel"
        width="1024"
        height="996"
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
          <p class="mt-2 text-sm leading-relaxed text-ink-muted">
            {feature.copy}
          </p>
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
          <span class="text-xs text-ink-muted tabular-nums sm:text-sm">
            {String(index + 1).padStart(2, "0")}
          </span>
          <p>
            <span class="font-medium text-ink">{step.title}</span>
            {step.copy}
          </p>
        </li>
      {/each}
    </ol>
  </section>

  <section class="grid gap-5 border-t border-line pt-8 sm:grid-cols-12" aria-labelledby="zip-title">
    <h2 id="zip-title" class="font-display text-2xl font-medium text-ink sm:col-span-4">
      Inside a sorted ZIP
    </h2>
    <div class="grid min-w-0 gap-8 sm:col-span-8 lg:grid-cols-12">
      <div
        class="min-w-0 rounded-md border border-line bg-panel p-4 text-sm leading-relaxed text-ink lg:col-span-5"
      >
        <p class="whitespace-pre-wrap">{zipTree}</p>
        <p class="mt-4 border-t border-line pt-4 wrap-break-word text-ink">
          {reportHeader}
        </p>
      </div>
      <div class="flex flex-col lg:col-span-7">
        <p class="max-w-xl text-base leading-relaxed text-ink-muted">
          Every run exports a ZIP with category folders and a CSV report of each file.
        </p>
        {#each zipFacts as fact (fact.title)}
          <div class="mt-6 border-t border-line pt-4 text-sm leading-relaxed text-ink-muted">
            <h3 class="text-base font-medium text-ink">{fact.title}</h3>
            <p class="mt-2">{fact.copy}</p>
          </div>
        {/each}
      </div>
    </div>
  </section>

  <section
    class="grid gap-5 border-t border-line pt-8 sm:grid-cols-12"
    aria-labelledby="review-title"
  >
    <h2 id="review-title" class="font-display text-2xl font-medium text-ink sm:col-span-4">
      Review instead of guessing
    </h2>
    <div class="grid items-start gap-8 sm:col-span-8 lg:grid-cols-12">
      <div class="lg:col-span-5">
        <p class="max-w-md text-base leading-relaxed text-ink-muted">
          The sorter groups uncertain photos by similarity. Choose one category to apply it to a
          whole cluster.
        </p>
        <p class="mt-4 max-w-md text-base leading-relaxed text-ink-muted">
          Save &amp; rebuild rewrites the ZIP with your choices without running the model again.
        </p>
      </div>
      <div class="min-w-0 lg:col-span-7">
        <img
          src="/review-preview.png"
          alt="The review queue with a suggested category and a category picker"
          width="1024"
          height="1363"
          class="w-full rounded-md border border-line bg-panel"
        />
      </div>
    </div>
  </section>

  <section
    class="grid gap-5 border-t border-line pt-8 sm:grid-cols-12"
    aria-labelledby="server-title"
  >
    <h2 id="server-title" class="font-display text-2xl font-medium text-ink sm:col-span-4">
      Works without a server
    </h2>
    <div class="sm:col-span-8">
      <div class="grid gap-6 sm:grid-cols-3">
        {#each serverFacts as fact (fact.title)}
          <div class="min-w-0 border-t border-line pt-4">
            <h3 class="text-base font-medium text-ink">{fact.title}</h3>
            <p class="mt-2 text-sm leading-relaxed text-ink-muted">
              {fact.copy}
            </p>
          </div>
        {/each}
      </div>
      <div class="mt-8 border-t border-line">
        {#each faqs as faq (faq.question)}
          <details class="group border-b border-line">
            <summary
              class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-4 text-sm font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas [&::-webkit-details-marker]:hidden"
            >
              {faq.question}
              <span
                aria-hidden="true"
                class="text-lg leading-none text-ink-muted group-open:hidden"
              >
                +
              </span>
              <span
                aria-hidden="true"
                class="hidden text-lg leading-none text-ink-muted group-open:inline"
              >
                −
              </span>
            </summary>
            <p class="max-w-2xl pb-4 text-sm leading-relaxed text-ink-muted">
              {faq.answer}
            </p>
          </details>
        {/each}
      </div>
    </div>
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
