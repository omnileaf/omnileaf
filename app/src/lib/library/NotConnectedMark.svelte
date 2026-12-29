<script lang="ts">
  import { Unplug } from "@lucide/svelte";
  import type { ClassValue } from "svelte/elements";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { coverTileLook } from "./cover-tile";
  import { IosPhone } from "./ios-phone.svelte.ts";

  const MARK_ICON_SIZE = 12;

  let { class: className }: { class?: ClassValue } = $props();

  const ios = new IosPhone();
  const look = coverTileLook(currentPlatform()).notConnected;
</script>

{#if look !== undefined}
  <span data-slot="not-connected" class={[look.mark, className]}>
    {#if ios.isOn}
      <Icon name="unplug" size={MARK_ICON_SIZE} class="shrink-0" />
    {:else}
      <Unplug size={MARK_ICON_SIZE} aria-hidden="true" class="shrink-0" />
    {/if}
    <span class="truncate">{m.library_not_connected()}</span>
  </span>
{/if}
