<script lang="ts">
  import { tick, untrack } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import type { FolderAdding } from "./folder-adding.svelte.ts";
  import type { FolderOrderOffer } from "./folder-order-offers.ts";
  import { folderRemovals } from "./folder-removals.ts";
  import FolderReadingOrderDialog from "./FolderReadingOrderDialog.svelte";

  let {
    adding,
    usesStandIns,
    mayAsk = () => true,
    onAsked,
    asksOneAtATime = false,
    focusAfter,
  }: {
    adding: FolderAdding;
    usesStandIns: boolean;
    mayAsk?: (offer: FolderOrderOffer) => boolean;
    onAsked?: ((offer: FolderOrderOffer) => void) | undefined;
    asksOneAtATime?: boolean;
    focusAfter: () => void;
  } = $props();

  const removals = folderRemovals();
  const asked = $derived(
    adding.orderOffersBesides(removals).filter((offer) => mayAsk(offer)),
  );
  const offers = $derived(asksOneAtATime ? asked.slice(0, 1) : asked);
  let opened: FolderOrderOffer | undefined = $state();
  let opener: HTMLButtonElement | undefined;
  const shown = $derived(
    offers.find(({ folder }) => folder === opened?.folder),
  );

  $effect(() => {
    const [first] = offers;
    if (first !== undefined) {
      untrack(() => onAsked?.(first));
    }
  });

  function shownName(offer: FolderOrderOffer): string {
    return usesStandIns ? folderStandIn(offer.name) : offer.name;
  }

  async function dismiss(offer: FolderOrderOffer): Promise<void> {
    adding.dismissOrderOffer(offer.folder);
    opened = undefined;
    await tick();
    focusAfter();
  }
</script>

{#each offers as offer (offer.folder)}
  <div
    class="flex flex-col items-start gap-sm rounded-card border border-border bg-card p-md linux:border-0 linux:shadow-card-rest"
  >
    <p class="text-body">{m.folder_order_offer({ name: shownName(offer) })}</p>
    <div class="flex flex-wrap gap-xs">
      <Button
        look="dialog-primary"
        aria-label={m.folder_order_offer_action({ name: shownName(offer) })}
        onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
          opener = event.currentTarget;
          opened = offer;
        }}
      >
        {m.folder_order_title()}
      </Button>
      <Button
        look="dialog-secondary"
        aria-label={m.folder_order_skip_action({ name: shownName(offer) })}
        onclick={() => {
          void dismiss(offer);
        }}
      >
        {m.folder_order_skip()}
      </Button>
    </div>
  </div>
{/each}

{#if shown !== undefined}
  <FolderReadingOrderDialog
    folder={shown.folder}
    name={shownName(shown)}
    onClose={() => {
      opened = undefined;
    }}
    onSave={() => {
      void dismiss(shown);
    }}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      if (opener?.isConnected === true) opener.focus();
    }}
  />
{/if}
