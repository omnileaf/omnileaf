<script lang="ts">
  import { type ComponentProps, untrack } from "svelte";

  import { FolderRemovals, shareFolderRemovals } from "./folder-removals.ts";
  import LibraryFolderSettings from "./LibraryFolderSettings.svelte";

  let {
    removals,
    ...props
  }: ComponentProps<typeof LibraryFolderSettings> & {
    removals: FolderRemovals;
  } = $props();

  shareFolderRemovals(untrack(() => removals));
</script>

<LibraryFolderSettings {...props} />
