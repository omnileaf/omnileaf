<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import type { FolderToLink } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  import FoldersToLinkRows from "./FoldersToLinkRows.svelte";

  let {
    folders,
    usesStandIns,
    isLinking,
    onLink,
    onPutOff,
  }: {
    folders: readonly FolderToLink[];
    usesStandIns: boolean;
    isLinking: boolean;
    onLink: (folder: FolderToLink) => void;
    onPutOff: () => void;
  } = $props();

  const titleId = $props.id();
</script>

<section
  data-link-folders
  aria-labelledby={titleId}
  class="mx-lg my-sm flex flex-col rounded-card border border-native-button-outline-edge pbs-lg pbe-sm"
>
  <h2
    id={titleId}
    class="px-lg pbe-xs text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title"
  >
    {m.backups_link_title()}
  </h2>
  <p class="px-lg text-native-row-subtitle text-muted">
    {m.backups_link_body()}
  </p>
  <FoldersToLinkRows
    {folders}
    {usesStandIns}
    {isLinking}
    {onLink}
    class="mbs-sm"
  />
  <div class="flex justify-end px-md">
    <Button type="button" variant="plain" class="px-md" onclick={onPutOff}>
      {m.backups_not_now()}
    </Button>
  </div>
</section>
