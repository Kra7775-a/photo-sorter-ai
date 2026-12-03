<script module lang="ts">
  import { tv, type VariantProps } from "tailwind-variants";

  export const badgeVariants = tv({
    base: "inline-flex items-center rounded-md border font-medium tabular-nums",
    variants: {
      tone: {
        neutral: "border-line bg-panel text-ink-muted",
        accent: "border-accent-line bg-accent-soft text-ink",
        danger: "border-danger bg-danger-soft text-danger",
      },
      size: {
        sm: "h-6 px-2 text-xs",
        md: "h-8 px-2.5 text-sm",
      },
    },
    defaultVariants: {
      tone: "neutral",
      size: "sm",
    },
  });

  export type BadgeVariants = VariantProps<typeof badgeVariants>;
  export type BadgeTone = NonNullable<BadgeVariants["tone"]>;
  export type BadgeSize = NonNullable<BadgeVariants["size"]>;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  type Props = BadgeVariants & {
    class?: string;
    live?: "polite" | "assertive";
    children?: Snippet;
  };

  let { tone = "neutral", size = "sm", class: className = "", live, children }: Props = $props();
</script>

<span class={`${badgeVariants({ tone, size })} ${className}`} aria-live={live}>
  {@render children?.()}
</span>
