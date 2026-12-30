<script lang="ts">
  import { onMount } from "svelte";

  import { goto } from "$app/navigation";
  import { resolve } from "$app/paths";
  import {
    type AddFolder,
    addFolderKeepingResult,
  } from "#lib/library/add-folder.ts";
  import AddingToasts from "#lib/library/AddingToasts.svelte";
  import { FolderAdding } from "#lib/library/folder-adding.svelte.ts";
  import { folderOrderOffers } from "#lib/library/folder-order-offers.ts";
  import {
    CORE_FOLDER_SCANS,
    followFolderScans,
  } from "#lib/library/folder-scans.ts";
  import type { Notices } from "#lib/notices/notices.ts";

  let {
    notices,
    usesStandIns,
    onAdded,
  }: {
    notices: Notices;
    usesStandIns: boolean;
    onAdded: () => void;
  } = $props();

  const addFolder: AddFolder = async () => {
    const result = await addFolderKeepingResult();
    if (result.status === "ok" && result.data !== null) {
      onAdded();
    }
    return result;
  };
  const adding = new FolderAdding(addFolder, () => notices, {
    orders: folderOrderOffers(),
  });

  export function add(): void {
    void adding.add();
  }

  onMount(() => followFolderScans(CORE_FOLDER_SCANS, [adding]));
</script>

<AddingToasts
  source={CORE_FOLDER_SCANS}
  {notices}
  {usesStandIns}
  showBooks={() => () => {
    void goto(resolve("/(app)"));
  }}
/>
