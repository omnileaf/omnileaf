<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { NotifyOffer } from "./notify-offer.svelte.ts";

  let { offer, class: className }: { offer: NotifyOffer; class?: string } =
    $props();
</script>

{#if offer.isShown}
  <Button
    type="button"
    variant="plain"
    class={cn("text-start", className)}
    onclick={() => {
      void offer.ask();
    }}
  >
    {m.backups_notify_when_done()}
  </Button>
{/if}
