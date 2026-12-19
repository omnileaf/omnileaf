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
  const importToasts = new SvelteMap<ScanId, { outcome: FolderOutcome }>();

  function followImport({ scan, revision, task }: FolderScanState): void {
    if (task.kind !== "importing") {
      return;
    }
    const before = importRevisions.get(scan);
    if (before !== undefined && revision <= before) {
      return;
    }
    importRevisions.set(scan, revision);
    if (task.step.kind !== "finished") {
      return;
    }
    const outcome: FolderOutcome = { kind: "scanned", scan: task.step.result };
    const shown = importToasts.get(scan);
    if (shown !== undefined) {
      shown.outcome = outcome;
    } else if (
      before !== undefined &&
      addsBooks(task.step.result) &&
      !removals.hasImport(scan)
    ) {
      const adding = $state({ outcome });
      importToasts.set(scan, adding);
      followInToast(adding);
    }
  }

  onMount(() =>
    followFolderScans(source, [
      followed,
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

  function followInToast(adding: { readonly outcome: FolderOutcome }): void {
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

  let wasFollowed = false;

  $effect(() => {
    const isFollowed = isFollowedInToast(followed.outcome);
    if (isFollowed && !wasFollowed) {
      untrack(() => {
        followInToast(followed);
      });
    }
    wasFollowed = isFollowed;
  });
</script>
