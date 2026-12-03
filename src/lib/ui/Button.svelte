<script module lang="ts">
  import { tv, type VariantProps } from "tailwind-variants";

  export const buttonVariants = tv({
    base: "inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas active:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 aria-busy:cursor-wait aria-disabled:cursor-not-allowed aria-disabled:opacity-60 pointer-coarse:min-h-11",
    variants: {
      variant: {
        solid: "",
        soft: "",
        ghost: "",
        outline: "",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-5 text-base",
      },
      tone: {
        accent: "",
        danger: "",
      },
    },
    compoundVariants: [
      {
        variant: "solid",
        tone: "accent",
        class: "bg-accent text-on-accent hover:bg-accent-strong",
      },
      { variant: "solid", tone: "danger", class: "bg-danger text-on-accent hover:opacity-90" },
      { variant: "soft", tone: "accent", class: "bg-accent-soft text-ink hover:bg-accent-line" },
      { variant: "soft", tone: "danger", class: "bg-danger-soft text-danger hover:opacity-80" },
      { variant: "ghost", tone: "accent", class: "text-accent hover:bg-accent-soft" },
      { variant: "ghost", tone: "danger", class: "text-danger hover:bg-danger-soft" },
      {
        variant: "outline",
        tone: "accent",
        class: "border border-accent-line text-accent hover:bg-accent-soft",
      },
      {
        variant: "outline",
        tone: "danger",
        class: "border border-danger text-danger hover:bg-danger-soft",
      },
    ],
    defaultVariants: {
      variant: "solid",
      size: "md",
      tone: "accent",
    },
  });

  export type ButtonVariants = VariantProps<typeof buttonVariants>;
  export type ButtonVariant = NonNullable<ButtonVariants["variant"]>;
  export type ButtonSize = NonNullable<ButtonVariants["size"]>;
  export type ButtonTone = NonNullable<ButtonVariants["tone"]>;
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  import { Button as ButtonUI } from "bits-ui";

  type Props = ButtonVariants & {
    href?: string;
    download?: string;
    disabled?: boolean;
    loading?: boolean;
    type?: "button" | "submit" | "reset";
    /** Keep native button semantics and focus ring, but supply all visual classes. */
    bare?: boolean;
    ariaLabel?: string;
    ariaExpanded?: boolean;
    ariaControls?: string;
    ariaCurrent?: "page" | "step" | "location" | "date" | "time" | boolean;
    title?: string;
    class?: string;
    onclick?: (event: MouseEvent) => void;
    children?: Snippet;
  };

  let {
    variant = "solid",
    size = "md",
    tone = "accent",
    href,
    download,
    disabled = false,
    loading = false,
    type = "button",
    bare = false,
    ariaLabel,
    ariaExpanded,
    ariaControls,
    ariaCurrent,
    title,
    class: className = "",
    onclick,
    children,
  }: Props = $props();

  const bareClasses =
    "inline-flex items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 focus-visible:ring-offset-canvas pointer-coarse:min-h-11";
  const classes = $derived(
    `${bare ? bareClasses : buttonVariants({ variant, size, tone })} ${className}`.trim(),
  );

  // bits-ui switches to an anchor when `href` is set: `type` is invalid there.
  const rootProps = $derived(
    href
      ? {
          href,
          download,
          disabled,
          onclick,
          "aria-busy": loading || undefined,
          "aria-label": ariaLabel,
          "aria-current": ariaCurrent,
          title,
        }
      : {
          type,
          disabled,
          onclick,
          "aria-busy": loading || undefined,
          "aria-label": ariaLabel,
          "aria-expanded": ariaExpanded,
          "aria-controls": ariaControls,
          title,
        },
  );
</script>

<ButtonUI.Root {...rootProps} class={classes}>
  {@render children?.()}
</ButtonUI.Root>
