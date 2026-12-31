<script lang="ts">
  import { Unplug } from "@lucide/svelte";
  import type { ClassValue } from "svelte/elements";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { coverTileLook } from "./cover-tile";
  import { IosPhone } from "./ios-phone.svelte.ts";

  const MARK_ICON_SIZE = 12;
  /** Takes its height from the words beside it, so an icon wrapped onto a line of its own shows nothing. */
  const ICON_ONLY_BESIDE_WORDS =
    "relative shrink-0 self-stretch overflow-clip inline-md";

  let { class: className }: { class?: ClassValue } = $props();

  const ios = new IosPhone();
  const look = coverTileLook(currentPlatform()).notConnected;
</script>

{#if look !== undefined}
  <span data-slot="not-connected" class={[look.mark, className]}>
    {#if ios.isOn}
      <span class={ICON_ONLY_BESIDE_WORDS}>
        <Icon
          name="unplug"
          size={MARK_ICON_SIZE}
          class="absolute inset-s-none inset-be-none"
        />
      </span>
      <span class="text-center">{m.library_not_connected()}</span>
    {:else}
      <Unplug size={MARK_ICON_SIZE} aria-hidden="true" class="shrink-0" />
      <span class="truncate">{m.library_not_connected()}</span>
    {/if}
  </span>
{/if}
