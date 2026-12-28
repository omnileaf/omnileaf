<script lang="ts">
  import { afterNavigate } from "$app/navigation";
  import { page } from "$app/state";
  import { getPreviousScreens } from "#lib/navigation/previous-screens.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import type { FolderAdding } from "./folder-adding.svelte.ts";
  import {
    type FolderOrderOffer,
    folderOrderOffers,
  } from "./folder-order-offers.ts";
  import FolderReadingOrderOffers from "./FolderReadingOrderOffers.svelte";

  let {
    adding,
    usesStandIns,
    returnsBeforeCovers,
    focusAfter,
  }: {
    adding: FolderAdding;
    usesStandIns: boolean;
    returnsBeforeCovers: boolean;
    focusAfter: () => void;
  } = $props();

  const orders = folderOrderOffers();
  const waiting = new Set(orders.offers.map(({ folder }) => folder));
  const isShownAlready = getPreviousScreens().isLandingOn(page.url.pathname);

  let isAsking: boolean | undefined = $state();
  let told = $state("");

  /** Scroll is put back before this runs and nothing is painted until it has, so an offer comes with the first covers or not at all. */
  afterNavigate(({ type }) => {
    isAsking ??=
      !isShownAlready &&
      !(type === "popstate" && returnsBeforeCovers) &&
      (document.querySelector("main")?.scrollTop ?? 0) === 0;
  });

  function mayAsk({ folder }: FolderOrderOffer): boolean {
    return isAsking === true && waiting.has(folder);
  }

  function tell({ folder, name }: FolderOrderOffer): void {
    if (!orders.isTold(folder)) {
      told = m.folder_order_offer({
        name: usesStandIns ? folderStandIn(name) : name,
      });
      orders.tell(folder);
    }
  }
</script>

<p role="status" class="sr-only">{told}</p>
<div data-comes-with-return>
  <FolderReadingOrderOffers
    {adding}
    {usesStandIns}
    {mayAsk}
    onAsked={tell}
    asksOneAtATime
    {focusAfter}
  />
</div>
