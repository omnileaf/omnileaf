<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import type { FolderScan, FolderScanState } from "#lib/ipc/bindings.ts";
  import type { Notices } from "#lib/notices/notices.ts";
  import { focusPageHeading } from "#lib/navigation/page-heading.ts";
  import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";

  import {
    type FolderScanSource,
    type ScanId,
    followFolderScans,
  } from "./folder-scans";
  import {
    type FolderOrderOffer,
    folderOrderOffers,
  } from "./folder-order-offers.ts";
  import { folderRemovals } from "./folder-removals.ts";
  import FolderReadingOrderDialog from "./FolderReadingOrderDialog.svelte";
  import { type FolderOutcome, FollowedAdd } from "./followed-add.svelte";
  import { type ScanCard, ScanCards } from "./scan-cards.svelte";
  import ScanToast from "./ScanToast.svelte";
  import type { ScanOrder } from "./scan-order.ts";
  import { addsBooks, folderNameShown, problemsIn } from "./scan-wording";

  let {
    source,
    notices,
    usesStandIns,
    showBooks,
  }: {
    source: FolderScanSource;
    notices: Notices;
    usesStandIns: boolean;
    showBooks: () => (() => void) | undefined;
  } = $props();

  const android = androidListLook();
  const followed = new FollowedAdd();

  const removals = folderRemovals();
  const importRevisions = new SvelteMap<ScanId, number>();
  const cards = new ScanCards();
  const orders = folderOrderOffers();
  let choosing: FolderOrderOffer | undefined = $state();

  function orderName({ name }: FolderOrderOffer): string {
    return usesStandIns ? folderStandIn(name) : name;
  }

  async function endOrder(offer: FolderOrderOffer): Promise<void> {
    orders.dismiss(offer.folder);
    choosing = undefined;
    await tick();
    focusPageHeading({ preventScroll: true });
  }

  function orderOf(scan: ScanId): ScanOrder {
    const isInLibrary = (): boolean => showBooks() === undefined;
    return {
      isAwaited: () => isInLibrary() && orders.isAwaited(scan),
      offer: () => {
        const [oldest] = orders.offersBesides(removals);
        return isInLibrary() && oldest?.scan === scan ? oldest : undefined;
      },
      nameOf: orderName,
      onOffered: ({ folder }) => {
        orders.tell(folder);
      },
      onChoose: (offer) => {
        choosing = offer;
      },
      onSkip: (offer) => {
        void endOrder(offer);
      },
    };
  }

  function followImport({ scan, revision, task }: FolderScanState): void {
    if (task.kind !== "importing") {
      return;
    }
    const before = importRevisions.get(scan);
    if (before !== undefined && revision <= before) {
      return;
    }
    importRevisions.set(scan, revision);
    if (
      before !== undefined &&
      task.step.kind === "finished" &&
      addsBooks(task.step.result) &&
      !cards.has(scan) &&
      !removals.hasImport(scan)
    ) {
      followInToast(
        scan,
        cards.card(scan, { kind: "scanned", scan: task.step.result }, revision),
      );
    }
  }

  onMount(() =>
    followFolderScans(source, [
      followed,
      orders,
      cards,
      {
        follow: followImport,
        heardAll: () => undefined,
        finishedShown: [],
      },
    ]),
  );

  function isFollowedInToast(outcome: FolderOutcome): boolean {
    return (
      (!android.isOn &&
        (outcome.kind === "finding" || outcome.kind === "reading")) ||
      (outcome.kind === "scanned" &&
        addsBooks(outcome.scan) &&
        followed.wasSeenRunning)
    );
  }

  function followInToast(scan: ScanId, adding: ScanCard): void {
    notices.present(
      ScanToast,
      (toast) => ({
        adding,
        toast,
        folderName: (added: FolderScan) => folderNameShown(added, usesStandIns),
        problemsIn,
        onShow: showBooks(),
        order: orderOf(scan),
      }),
      "polite",
    );
  }

  $effect(() => {
    const scan = followed.latest;
    if (
      scan !== undefined &&
      !cards.has(scan) &&
      isFollowedInToast(followed.outcome)
    ) {
      untrack(() => {
        followInToast(scan, cards.card(scan, followed.outcome));
      });
    }
  });
</script>

{#if choosing !== undefined}
  {const offer = $derived(choosing)}
  <FolderReadingOrderDialog
    folder={offer.folder}
    name={orderName(offer)}
    onClose={() => {
      choosing = undefined;
    }}
    onSave={() => {
      void endOrder(offer);
    }}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      focusPageHeading({ preventScroll: true });
    }}
  />
{/if}
