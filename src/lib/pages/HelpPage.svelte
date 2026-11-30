<script lang="ts">
  import SiteHeader from "../components/SiteHeader.svelte";
  import Button from "../ui/Button.svelte";

  const codeClass = "rounded bg-accent-soft px-1 py-0.5 text-ink";
</script>

<svelte:head>
  <title>Help — AI Photo Sorter</title>
</svelte:head>

<SiteHeader />

<main class="mx-auto flex w-full max-w-3xl flex-col gap-16 px-6 py-16">
  <section
    class="hero-enter flex flex-col items-start gap-5"
    data-enter
    aria-labelledby="help-title"
  >
    <h1 id="help-title" class="text-4xl font-semibold tracking-tight text-ink">Help</h1>
    <p class="text-lg leading-relaxed text-ink-muted">
      Answers about categories, ZIP contents and offline use.
    </p>
    <Button href="/app" size="lg" class="transition hover:-translate-y-0.5 active:translate-y-0">
      Try without account
    </Button>
  </section>

  <section class="grid gap-4 sm:grid-cols-12" aria-labelledby="help-categories">
    <h2 id="help-categories" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      Categories and prompts
    </h2>
    <p class="text-base leading-relaxed text-ink-muted sm:col-span-8">
      Enter one English category per line. MobileCLIP's text encoder only understands English, so
      translated labels produce almost random results. Each label is classified with the prompt
      <code class={codeClass}>a photo of &lt;label&gt;</code>, which noticeably improves short
      labels such as <code class={codeClass}>cat</code>.
    </p>
  </section>

  <section class="grid gap-4 sm:grid-cols-12" aria-labelledby="help-zip">
    <h2 id="help-zip" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      What is inside a sorted ZIP
    </h2>
    <ul class="flex flex-col sm:col-span-8">
      <li
        class="border-t border-line py-4 text-base leading-relaxed text-ink-muted first:border-t-0"
      >
        Photos are placed into folders named after their category.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        Only the file name is kept; directories inside the archive are not preserved.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        Duplicate names get a <code class={codeClass}> (2)</code> suffix.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        <code class={codeClass}>report.csv</code> at the root uses a BOM and CRLF line endings, and lists
        source, category, confidence and status.
      </li>
      <li class="border-t border-line py-4 text-base leading-relaxed text-ink-muted">
        HEIC/TIFF files and images that fail to decode are skipped, but still appear in the report.
      </li>
    </ul>
  </section>

  <section class="grid gap-4 sm:grid-cols-12" aria-labelledby="help-first-run">
    <h2 id="help-first-run" class="text-2xl font-semibold tracking-tight text-ink sm:col-span-4">
      First run and offline use
    </h2>
    <p class="text-base leading-relaxed text-ink-muted sm:col-span-8">
      The int8 MobileCLIP-B model is about 145 MB. It is downloaded from Hugging Face on first use
      and cached by the browser; inference then runs locally in a Web Worker and usually takes
      hundreds of milliseconds per photo. The app shell and cached model keep working offline.
      Accounts and metadata sync require the optional server, and sync stays off until you turn it
      on yourself.
    </p>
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
