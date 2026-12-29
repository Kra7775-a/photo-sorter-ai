<script lang="ts">
  import SiteHeader from "../components/SiteHeader.svelte";
  import Button from "../ui/Button.svelte";
</script>

<svelte:head>
  <title>Page not found — AI Photo Sorter</title>
</svelte:head>

<SiteHeader />

<main class="mx-auto flex w-full max-w-5xl flex-col px-6 py-20">
  <section
    class="hero-enter flex flex-col items-start gap-4"
    data-enter
    aria-labelledby="not-found-title"
  >
    <h1
      id="not-found-title"
      class="font-display text-4xl leading-tight font-medium text-ink sm:text-5xl"
    >
      Page not found
    </h1>
    <p class="max-w-2xl text-base leading-relaxed text-ink-muted">
      This page doesn't exist. The sorter is available at
      <a
        href="/app"
        class="rounded font-medium text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
      >
        /app
      </a>.
    </p>
    <Button href="/" variant="soft" size="md">Back to the homepage</Button>
  </section>
</main>
