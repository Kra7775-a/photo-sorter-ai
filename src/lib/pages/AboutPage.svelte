<script lang="ts">
  import SiteHeader from "../components/SiteHeader.svelte";
  import Button from "../ui/Button.svelte";
</script>

<svelte:head>
  <title>About — AI Photo Sorter</title>
</svelte:head>

<SiteHeader />

<main class="mx-auto flex w-full max-w-3xl flex-col gap-16 px-6 py-16">
  <section
    class="hero-enter flex flex-col items-start gap-5"
    data-enter
    aria-labelledby="about-title"
  >
    <h1 id="about-title" class="text-4xl font-semibold tracking-tight text-ink">About</h1>
    <p class="text-lg leading-relaxed text-ink-muted">A photo sorter that runs in the browser.</p>
    <Button href="/app" size="lg" class="transition hover:-translate-y-0.5 active:translate-y-0">
      Try without account
    </Button>
  </section>

  <section class="grid gap-4 sm:grid-cols-12" aria-labelledby="about-project">
    <h2 id="about-project" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      The project
    </h2>
    <p class="text-base leading-relaxed text-ink-muted sm:col-span-8">
      AI Photo Sorter groups photos by what they show. It is built around a small open-source vision
      model that runs entirely in the browser, so you can sort a collection without sending it
      anywhere. An account is optional and only exists to sync metadata between devices.
    </p>
  </section>

  <section class="grid gap-4 sm:grid-cols-12" aria-labelledby="about-stack">
    <h2 id="about-stack" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      The stack
    </h2>
    <p class="text-base leading-relaxed text-ink-muted sm:col-span-8">
      SvelteKit in SPA mode with Svelte 5 runes, Tailwind CSS v4 and TypeScript. Transformers.js and
      ONNX Runtime Web run MobileCLIP-B in int8 inside a Web Worker. ZIP files are read with zip.js
      and written with client-zip. A small Bun server provides the optional account and sync API.
    </p>
  </section>

  <section class="grid gap-4 sm:grid-cols-12" aria-labelledby="about-limits">
    <h2 id="about-limits" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      Limitations
    </h2>
    <ul class="flex flex-col sm:col-span-8">
      <li
        class="border-t border-line py-4 text-base leading-relaxed text-ink-muted first:border-t-0"
      >
        The text encoder is English-only, so categories must be written in English.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        The first run downloads about 145 MB of model files before sorting can start.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        MobileCLIP-B is small: results are approximate, and short or ambiguous labels need review.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        HEIC and TIFF images cannot be decoded by the browser and are skipped.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        Sync is unavailable when the app is used without the optional server.
      </li>
    </ul>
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
