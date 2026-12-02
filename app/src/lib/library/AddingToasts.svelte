<script lang="ts">
  import { onMount, untrack } from "svelte";

  import type { FolderScan } from "#lib/ipc/bindings.ts";
  import type { Notices } from "#lib/notices/notices.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";

  import { type FolderScanSource, followFolderScans } from "./folder-scans";
  import { type FolderOutcome, FollowedAdd } from "./followed-add.svelte";
  import ScanToast from "./ScanToast.svelte";
  import { folderNameShown, problemsIn } from "./scan-wording";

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

  onMount(() => followFolderScans(source, [followed]));

  function isFollowedInToast(outcome: FolderOutcome): boolean {
    return (
      (!android.isOn &&
        (outcome.kind === "finding" || outcome.kind === "reading")) ||
      (outcome.kind === "scanned" &&
        outcome.scan.books > 0 &&
        followed.wasSeenRunning)
    );
  }

  function followInToast(): void {
    notices.present(
      ScanToast,
      (toast) => ({
        adding: followed,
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
      untrack(followInToast);
    }
    wasFollowed = isFollowed;
  });
</script>
