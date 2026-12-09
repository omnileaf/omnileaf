<script lang="ts">
  import {
    Alert,
    AlertActions,
    AlertButton,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { LibraryFolder } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    EMPTIED_FOLDER_LOOKS,
    type EmptiedFolderLook,
  } from "./emptied-folder-looks";
  import { AndroidPhone } from "./android-phone.svelte";
  import { folderTitle } from "./folder-title";
  import type { EmptiedFolder } from "./rescans.svelte";

  type ButtonClick = MouseEvent & { currentTarget: HTMLButtonElement };

  let {
    folder,
    emptied,
    isBusy,
    onRescan,
    onRemove,
  }: {
    folder: LibraryFolder;
    emptied: EmptiedFolder;
    isBusy: boolean;
    onRescan: (asker: HTMLButtonElement) => void;
    onRemove: (asker: HTMLButtonElement) => void;
  } = $props();

  const titleId = $props.id();
  const look: EmptiedFolderLook = $derived(EMPTIED_FOLDER_LOOKS[emptied]);
  const name = $derived(folderTitle(folder));
  const android = new AndroidPhone();
</script>

<Alert
  tone="warning"
  icon={look.icon}
  iconName={android.isOn ? "triangle-alert" : look.iconName}
  role={look.role}
  aria-labelledby={titleId}
  class="mx-sm mbe-sm android:max-medium:mx-none android:max-medium:mbs-sm"
>
  <AlertTitle id={titleId} level={3}>{look.title({ name })}</AlertTitle>
  <AlertDescription
    class={[
      android.isOn ? ROW_SUBTITLE_TYPE : "text-body",
      "text-foreground opacity-100",
    ]}
  >
    {look.body({ name })}
  </AlertDescription>
  <AlertActions>
    <AlertButton
      emphasis="strong"
      disabled={isBusy}
      onclick={(event: ButtonClick) => {
        onRemove(event.currentTarget);
      }}
    >
      {look.remove()}
    </AlertButton>
    <AlertButton
      emphasis="quiet"
      disabled={isBusy}
      onclick={(event: ButtonClick) => {
        onRescan(event.currentTarget);
      }}
    >
      {m.library_rescan_folder()}
    </AlertButton>
  </AlertActions>
</Alert>
