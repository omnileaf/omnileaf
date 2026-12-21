<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import type { FolderScan, FolderScanState } from "#lib/ipc/bindings.ts";
  import type { Notices } from "#lib/notices/notices.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";

  import {
    type FolderScanSource,
    type ScanId,
    followFolderScans,
  } from "./folder-scans";
  import { folderRemovals } from "./folder-removals.ts";
  import { type FolderOutcome, FollowedAdd } from "./followed-add.svelte";
  import { type ScanCard, ScanCards } from "./scan-cards.svelte";
  import ScanToast from "./ScanToast.svelte";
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
        cards.card(scan, { kind: "scanned", scan: task.step.result }, revision),
      );
    }
  }

  onMount(() =>
    followFolderScans(source, [
      followed,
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

  function followInToast(adding: ScanCard): void {
    notices.present(
      ScanToast,
      (toast) => ({
        adding,
        toast,
        folderName: (scan: FolderScan) => folderNameShown(scan, usesStandIns),
        problemsIn,
        onShow: showBooks(),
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
        followInToast(cards.card(scan, followed.outcome));
      });
    }
  });
</script>
