<script lang="ts">
  import { FolderMinus, ShieldCheck } from "@lucide/svelte";

  import type { LibraryFolder } from "#lib/ipc/bindings.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { libraryFolderShown } from "#lib/screenshot-mode/stand-ins.ts";

  import { folderTitle } from "./folder-title";
  import FolderWell from "./FolderWell.svelte";

  const NOTE_ICON_SIZE = 16;

  let {
    folder,
    usesStandIns = false,
    books,
    onConfirm,
    onCancel,
  }: {
    folder: LibraryFolder | undefined;
    usesStandIns?: boolean;
    books: number | undefined;
    onConfirm: (folder: LibraryFolder) => void;
    onCancel: () => void;
  } = $props();

  const kept = lastShown(() => folder);
  const shown = $derived(
    kept.current === undefined
      ? undefined
      : libraryFolderShown(kept.current, usesStandIns),
  );
</script>

<ConfirmDialog
  isOpen={folder !== undefined}
  icon={FolderMinus}
  title={m.library_remove_folder_title()}
  confirmLabel={m.library_remove_folder_confirm()}
  cancelLabel={m.library_remove_folder_cancel()}
  iosPhoneLook="actionSheet"
  androidPhoneLook="choiceDialog"
  onConfirm={() => {
    if (folder !== undefined) {
      onConfirm(folder);
    }
  }}
  {onCancel}
>
  {#if shown !== undefined}
    <FolderWell
      title={folderTitle(shown)}
      detail={books === undefined
        ? shown.location
        : m.library_remove_folder_detail({
            location: shown.location,
            books,
          })}
    />
    <p
      class="flex items-start gap-sm text-footnote text-muted max-medium:text-label android:text-label"
    >
      <ShieldCheck
        size={NOTE_ICON_SIZE}
        aria-hidden="true"
        class="mbs-2xs shrink-0 text-accent"
      />
      <span class="min-inline-none">{m.library_remove_folder_note()}</span>
    </p>
  {/if}
</ConfirmDialog>
