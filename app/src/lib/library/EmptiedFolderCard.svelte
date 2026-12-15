<script lang="ts">
  import {
    Alert,
    AlertActions,
    AlertButton,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { LibraryFolder } from "#lib/ipc/bindings.ts";
  import { showFolderLabel } from "#lib/page/show-file.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    EMPTIED_FOLDER_LOOKS,
    type EmptiedFolderLook,
    emptiedFolderActions,
  } from "./emptied-folder-looks";
  import { AndroidPhone } from "./android-phone.svelte";
  import { folderTitle } from "./folder-title";
  import { ALERT_TEXT_BUTTON } from "./missing-folder-card";
  import type { EmptiedFolder } from "./rescans.svelte";

  type ButtonClick = MouseEvent & { currentTarget: HTMLButtonElement };

  const WRAPS_IN_ITS_COLUMN = "max-w-full whitespace-normal";
  const ANDROID_PHONE_ROWS =
    "android:max-medium:gap-y-xs android:max-medium:[&>[data-icon]:first-child]:row-span-3";

  let {
    folder,
    emptied,
    isBusy,
    onRescan,
    onRemove,
    onShow,
    isOpening = false,
  }: {
    folder: LibraryFolder;
    emptied: EmptiedFolder;
    isBusy: boolean;
    onRescan: (asker: HTMLButtonElement) => void;
    onRemove: (asker: HTMLButtonElement) => void;
    onShow?: ((asker: HTMLButtonElement) => void) | undefined;
    isOpening?: boolean;
  } = $props();

  const titleId = $props.id();
  const look: EmptiedFolderLook = $derived(EMPTIED_FOLDER_LOOKS[emptied]);
  const name = $derived(folderTitle(folder));
  const android = new AndroidPhone();
  const showLabel = showFolderLabel(currentPlatform());
  const actions = $derived(
    emptiedFolderActions(look, {
      isAndroidPhone: android.isOn,
      showsFolder: onShow !== undefined,
    }),
  );
  const showsTextButton = $derived(android.isOn && actions.includes("show"));
</script>

<Alert
  tone="warning"
  icon={look.icon}
  iconName={android.isOn ? "triangle-alert" : look.iconName}
  role={look.role}
  aria-labelledby={titleId}
  class={[
    "mx-sm mbe-sm android:max-medium:mx-none android:max-medium:mbs-sm",
    ANDROID_PHONE_ROWS,
  ]}
>
  <AlertTitle id={titleId} level={3}>{look.title({ name })}</AlertTitle>
  <AlertDescription
    class={[
      android.isOn ? ROW_SUBTITLE_TYPE : "text-body text-foreground",
      "opacity-100",
    ]}
  >
    {android.isOn ? look.androidPhoneBody({ name }) : look.body({ name })}
  </AlertDescription>
  <AlertActions class={showsTextButton ? "-ms-md mbs-xs" : undefined}>
    {#each actions as action (action)}
      {#if action === "remove"}
        <AlertButton
          emphasis="strong"
          disabled={isBusy}
          class={WRAPS_IN_ITS_COLUMN}
          onclick={(event: ButtonClick) => {
            onRemove(event.currentTarget);
          }}
        >
          {look.remove()}
        </AlertButton>
      {:else if action === "rescan"}
        <AlertButton
          emphasis="quiet"
          disabled={isBusy}
          class={WRAPS_IN_ITS_COLUMN}
          onclick={(event: ButtonClick) => {
            onRescan(event.currentTarget);
          }}
        >
          {m.library_rescan_folder()}
        </AlertButton>
      {:else}
        <AlertButton
          emphasis="quiet"
          aria-label={m.library_show_folder_label({ action: showLabel, name })}
          disabled={isBusy || isOpening}
          class={android.isOn
            ? [
                ALERT_TEXT_BUTTON,
                "native-target inline-flex items-center gap-sm",
              ]
            : WRAPS_IN_ITS_COLUMN}
          onclick={(event: ButtonClick) => {
            onShow?.(event.currentTarget);
          }}
        >
          {#if showsTextButton}
            <Icon
              name="folder-open"
              class="block-native-button-icon inline-native-button-icon"
            />
          {/if}
          {showLabel}
        </AlertButton>
      {/if}
    {/each}
  </AlertActions>
</Alert>
