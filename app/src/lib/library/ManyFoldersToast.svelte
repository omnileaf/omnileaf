<script lang="ts">
  import FolderToast from "./FolderToast.svelte";
  import { manyFoldersCardOf } from "./missing-folder-card.ts";
  import { MANY_FOLDERS_NOTICE_ID } from "./many-folders.ts";

  let {
    count,
    onShow,
    onDismiss,
  }: {
    count: number;
    onShow: () => void;
    onDismiss: () => void;
  } = $props();
</script>

<FolderToast
  noticeId={MANY_FOLDERS_NOTICE_ID}
  content={manyFoldersCardOf(count, onShow)}
  {onDismiss}
/>
