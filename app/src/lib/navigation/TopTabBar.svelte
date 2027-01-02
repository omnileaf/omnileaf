<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { DESTINATIONS } from "./destinations";
  import { pageShownLink } from "./page-shown-link.ts";
  import { type Section, SECTION_ROUTE_IDS } from "./sections";

  let {
    current,
    isOverGlow = false,
  }: { current: Section; isOverGlow?: boolean } = $props();

  const textScale = new TextScale();
</script>

<nav
  data-app-navigation
  aria-label={m.navigation_label()}
  class={[
    "fixed inset-x-lg inset-bs-page-top z-top-tab-bar mx-auto rounded-full p-xs shadow-native-shadow-glass backdrop-blur-glass backdrop-saturate-160 inline-top-tab-bar block-native-top-tab-bar",
    isOverGlow ? "bg-card/95" : "bg-native-tab-bar",
  ]}
>
  <ul class="flex block-full">
    {#each DESTINATIONS as { section, label } (section)}
      {const isSelected = $derived(section === current)}
      {const href = $derived(resolve(SECTION_ROUTE_IDS[section]))}
      <li class="flex min-inline-native-top-tab">
        <a
          {...pageShownLink(href, page.url)}
          {href}
          aria-current={isSelected ? "page" : undefined}
          class={[
            "relative flex flex-1 items-center justify-center rounded-full text-native-button/native-button font-native-bar-button tracking-native-button transition-tint min-inline-none before:absolute before:inset-x-none before:-inset-y-xs focus-visible:focus-ring focus-visible:-outline-offset-5 active:opacity-50",
            textScale.isLarge ? "px-sm" : "px-lg",
            isSelected
              ? "bg-native-tab-pill text-native-on-tab-pill"
              : "text-native-on-tab",
          ]}
        >
          <span class="truncate">{label()}</span>
        </a>
      </li>
    {/each}
  </ul>
</nav>
