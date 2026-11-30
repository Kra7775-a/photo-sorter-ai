<script lang="ts">
  import SiteHeader from "../components/SiteHeader.svelte";
  import Button from "../ui/Button.svelte";
</script>

<svelte:head>
  <title>Page not found — AI Photo Sorter</title>
</svelte:head>

<SiteHeader />

<main class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-6 py-20">
  <section
    class="hero-enter flex flex-col items-start gap-5"
    data-enter
    aria-labelledby="not-found-title"
  >
    <h1 id="not-found-title" class="text-4xl font-semibold tracking-tight text-ink">
      Page not found
    </h1>
    <p class="text-base leading-relaxed text-ink-muted">
      This page doesn't exist. The sorter is available at
      <a
        href="/app"
        class="rounded font-medium text-accent underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
        >/app</a
      >.
    </p>
    <Button href="/" variant="soft">Back to the homepage</Button>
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
