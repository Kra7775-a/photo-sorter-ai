<script lang="ts">
  import type { ArchiveView } from "../sorter/controller";
  import Badge from "../ui/Badge.svelte";
  import Button from "../ui/Button.svelte";
  import Card from "../ui/Card.svelte";
  import Icon from "../ui/Icon.svelte";
  import RunCounts from "./RunCounts.svelte";

  type Props = {
    result: ArchiveView;
  };

  let { result }: Props = $props();

  const reviewCount = $derived(result.counts.review ?? 0);
</script>

<div role="status">
  <Card padding="sm">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <Button href={result.url} download={result.name} size="sm" class="max-w-full truncate">
        <Icon name="download" />
        Download {result.name}
      </Button>
      <Badge tone="accent">
        <RunCounts counts={result.counts} />
      </Badge>
    </div>

    {#if reviewCount > 0}
      <p class="mt-2 text-xs text-ink-muted">
        {reviewCount}
        {reviewCount === 1 ? "file needs" : "files need"} manual review in
        <span class="font-medium text-ink">review/</span>.
      </p>
      <a
        href="/review"
        class="mt-1 inline-block rounded text-xs text-accent underline outline-none hover:text-accent-strong focus-visible:ring-2 focus-visible:ring-focus"
      >
        Review uncertain photos →
      </a>
    {/if}

    {#if result.failures.length > 0}
      <details class="mt-2 text-xs">
        <summary
          class="cursor-pointer rounded text-ink-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus"
        >
          Files with errors
        </summary>
        <ul class="mt-2 flex flex-col gap-1">
          {#each result.failures as issue (issue.source)}
            <li class="break-all">
              <span class="font-medium text-ink">{issue.source}</span> — {issue.error}
            </li>
          {/each}
        </ul>
      </details>
    {/if}
  </Card>
</div>
