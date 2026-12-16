<script lang="ts">
  import { onDestroy, onMount } from "svelte";

  import { createAuthClient } from "better-auth/client";
  import { registerSW } from "virtual:pwa-register";

  import { setAppContext } from "../lib/app/context";
  import { createAppController } from "../lib/app/controller";
  import { emptyAppSnapshot, type AppSnapshot } from "../lib/app/types";
  import { sortArchive } from "../lib/archive/sort";
  import { openCategoryStore } from "../lib/categories/store";
  import { createEngine } from "../lib/model/engine";
  import { openReviewStore } from "../lib/review/store";
  import { createSyncClient } from "../lib/sync/client";
  import { createSyncController } from "../lib/sync/controller";
  import { openStore } from "../lib/sync/store";

  import "@fontsource-variable/fraunces/wght.css";
  import "@fontsource-variable/ibm-plex-sans/wght.css";
  import "../app.css";

  let { children } = $props();

  let view = $state.raw<AppSnapshot>(emptyAppSnapshot());
  const app = createAppController({
    authClient: createAuthClient(),
    syncClient: createSyncClient({ baseUrl: window.location.origin }),
    createEngine,
    sortArchive,
    createUrl: (blob) => URL.createObjectURL(blob),
    revokeUrl: (url) => URL.revokeObjectURL(url),
    now: () => Date.now(),
    uuid: () => crypto.randomUUID(),
    storage: localStorage,
    cookie: () => document.cookie,
    openStore,
    openReviewStore,
    openCategoryStore,
    createSyncController,
    onSnapshot: (snapshot) => {
      view = snapshot;
    },
  });
  setAppContext({ app, view: () => view });
  onMount(() => {
    registerSW();
    void app.start();
    return () => app.stop();
  });
  onDestroy(() => {
    app.dispose();
    app.stop();
  });
</script>

<a
  href="#main"
  class="sr-only rounded-md bg-panel px-4 py-2 text-sm font-medium text-ink focus-visible:not-sr-only focus-visible:fixed focus-visible:top-4 focus-visible:left-4 focus-visible:z-50 focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas"
>
  Skip to main content
</a>
<div
  id="main"
  tabindex="-1"
  class="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
>
  {@render children()}
</div>
