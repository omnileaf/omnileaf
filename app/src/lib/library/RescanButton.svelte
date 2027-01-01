<script lang="ts">
  import { RefreshCw } from "@lucide/svelte";

  import type { ClassValue } from "svelte/elements";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { LibraryFolder } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { libraryFolderShown } from "#lib/screenshot-mode/stand-ins.ts";

  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { FOLDER_ACTION } from "./folder-action-look";
  import { folderTitle } from "./folder-title";
  import { ACTION_ICON_SIZE } from "./icon-size";
  import type { Rescans } from "./rescans.svelte";
  import RowActionButton from "./RowActionButton.svelte";

  let {
    folder,
    rescans,
    usesStandIns,
    class: className,
  }: {
    folder: LibraryFolder;
    rescans: Rescans;
    usesStandIns: boolean;
    class?: ClassValue;
  } = $props();

  const android = androidListLook();
  const spins = $derived(rescans.isRescanning(folder));
</script>

<RowActionButton
  label={m.library_rescan_folder_label({
    name: folderTitle(libraryFolderShown(folder, usesStandIns)),
  })}
  tooltip={m.library_rescan_folder()}
  disabled={rescans.isBusy}
  class={["ios:max-medium:text-accent", FOLDER_ACTION, className]}
  onclick={() => {
    void rescans.rescan(folder);
  }}
>
  {#if android.isOn}
    <Icon
      name="refresh-cw"
      class={[
        spins &&
          "motion-safe:animate-spin android:max-medium:motion-gentle:animate-spin",
      ]}
    />
  {:else}
    <RefreshCw
      size={ACTION_ICON_SIZE}
      aria-hidden="true"
      class={[spins && "motion-safe:animate-spin"]}
    />
  {/if}
</RowActionButton>
