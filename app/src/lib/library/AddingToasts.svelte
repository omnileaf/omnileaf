<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  import type { FolderScan, FolderScanState } from "#lib/ipc/bindings.ts";
  import type { Notices } from "#lib/notices/notices.ts";
  import { focusPageHeading } from "#lib/navigation/page-heading.ts";
  import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";

  import {
    type FolderScanSource,
    type ScanId,
    followFolderScans,
    hasEnded,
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
  const importsSeenRunning = new SvelteSet<ScanId>();
  const finishedImports = new SvelteMap<
    ScanId,
    { readonly revision: number; readonly result: FolderScan }
  >();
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
    if (!hasEnded(task)) {
      importsSeenRunning.add(scan);
    }
    if (
      task.step.kind === "finished" &&
      addsBooks(task.step.result) &&
      !removals.hasImport(scan)
    ) {
      finishedImports.set(scan, { revision, result: task.step.result });
    } else {
      finishedImports.delete(scan);
    }
  }

  onMount(() => {
    const stopFollowing = followFolderScans(source, [
      followed,
      orders,
      cards,
      {
        follow: followImport,
        heardAll: () => undefined,
        finishedShown: [],
      },
    ]);
    return () => {
      stopFollowing();
      cards.closeUnfinished();
    };
  });

  function isFollowedInToast(scan: ScanId, outcome: FolderOutcome): boolean {
    return (
      (!android.isOn &&
        (outcome.kind === "finding" || outcome.kind === "reading")) ||
      (outcome.kind === "scanned" &&
        addsBooks(outcome.scan) &&
        (followed.wasSeenRunning || orders.untold.has(scan)))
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
    const { outcome } = followed;
    if (scan === undefined) {
      return;
    }
    if (!cards.has(scan) && isFollowedInToast(scan, outcome)) {
      untrack(() => {
        followInToast(scan, cards.card(scan, outcome));
      });
    }
    if (outcome.kind === "scanned" && cards.has(scan)) {
      untrack(() => {
        orders.untold.tell(scan);
      });
    }
  });

  $effect(() => {
    for (const [scan, { revision, result }] of finishedImports) {
      if (
        !cards.has(scan) &&
        (importsSeenRunning.has(scan) || orders.untold.has(scan))
      ) {
        untrack(() => {
          followInToast(
            scan,
            cards.card(scan, { kind: "scanned", scan: result }, revision),
          );
          orders.untold.tell(scan);
        });
      }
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
