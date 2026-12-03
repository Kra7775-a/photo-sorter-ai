<script lang="ts">
  import { PRIVACY_STATEMENT } from "../app/copy";
  import SiteHeader from "../components/SiteHeader.svelte";
  import Button from "../ui/Button.svelte";
</script>

<svelte:head>
  <title>Privacy — AI Photo Sorter</title>
</svelte:head>

<SiteHeader />

<main class="mx-auto flex w-full max-w-5xl flex-col gap-10 px-6 py-12 sm:py-16">
  <section
    class="hero-enter flex flex-col items-start gap-5"
    data-enter
    aria-labelledby="privacy-title"
  >
    <h1
      id="privacy-title"
      class="font-display text-4xl leading-tight font-medium text-ink sm:text-5xl"
    >
      Privacy
    </h1>
    <p class="max-w-3xl font-display text-3xl leading-snug font-medium text-ink sm:text-4xl">
      {PRIVACY_STATEMENT}
    </p>
    <Button href="/app" size="md">Try without account</Button>
  </section>

  <section
    class="grid gap-4 border-t border-line pt-8 sm:grid-cols-12"
    aria-labelledby="privacy-storage"
  >
    <h2 id="privacy-storage" class="font-display text-2xl font-medium text-ink sm:col-span-4">
      What is stored where
    </h2>
    <ul class="flex flex-col sm:col-span-8">
      <li class="border-t border-line py-3 text-base leading-relaxed text-ink-muted">
        Photos are classified in your browser and are never uploaded, even with an account.
      </li>
      <li class="border-t border-line py-3 text-base leading-relaxed text-ink-muted">
        Sorting history stays in this browser by default. It only contains file names, categories,
        confidences and statuses, never the images themselves.
      </li>
      <li class="border-t border-line py-3 text-base leading-relaxed text-ink-muted">
        If you sign in and explicitly turn on sync, file names and categories are encrypted and sent
        to the optional server so you can see the same history on another device.
      </li>
      <li class="border-t border-line py-3 text-base leading-relaxed text-ink-muted">
        The server operator holds the decryption key and can access that metadata. Deleting your
        account from the account dialog also deletes the server data.
      </li>
    </ul>
    <p class="mt-4 max-w-2xl text-base leading-relaxed text-ink sm:col-span-8 sm:col-start-5">
      You can use every sorting feature as a guest, without creating an account or contacting a
      server.
    </p>
  </section>
</main>
