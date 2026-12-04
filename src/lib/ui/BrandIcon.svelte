<script lang="ts">
  type Props = {
    size?: number;
    class?: string;
  };

  let { size = 18, class: className = "" }: Props = $props();
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 64 64"
  fill="none"
  class={className}
  aria-hidden="true"
  focusable="false"
>
  <path
    fill="currentColor"
    opacity=".55"
    transform="rotate(-9 19 22)"
    d="M4 10h26a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3Z"
  />
  <path
    fill="currentColor"
    fill-rule="evenodd"
    transform="rotate(8 31 20)"
    d="M20 8h22a3 3 0 0 1 3 3v18a3 3 0 0 1-3 3H20a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3Zm4 7a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Zm-6 16 6-7 4 4 3-3 6 6H18Z"
  />
  <path
    fill="currentColor"
    d="M10 34h17l4 5h23a3 3 0 0 1 3 3v9a3 3 0 0 1-3 3H10a3 3 0 0 1-3-3V42a3 3 0 0 1 3-3Z"
  />
  <path
    fill="currentColor"
    d="M55 5c0 5-2.5 7.5-7.5 7.5 5 0 7.5 2.5 7.5 7.5 0-5 2.5-7.5 7.5-7.5C62.5 12.5 55 10 55 5Z"
  />
</svg>
