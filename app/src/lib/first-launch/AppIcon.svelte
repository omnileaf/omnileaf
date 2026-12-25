<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import iconUrl from "#branding/icon.svg?url";

  let {
    isRound = false,
    class: className,
  }: { isRound?: boolean; class?: ClassValue } = $props();
</script>

{#if isRound}
  <span
    data-slot="app-mark"
    aria-hidden="true"
    class={["block shrink-0 overflow-hidden rounded-full", className]}
  >
    <img
      src={iconUrl}
      alt=""
      class="block-full inline-full android:max-medium:scale-105"
    />
  </span>
{:else}
  <img src={iconUrl} alt="" class={className} />
{/if}
