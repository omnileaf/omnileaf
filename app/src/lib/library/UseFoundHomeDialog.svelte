<script lang="ts">
  import { Library } from "@lucide/svelte";

  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { dateLocale } from "#lib/general/date-locale.ts";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { placeStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import FolderWell from "./FolderWell.svelte";
  import type { FoundHome } from "./home-folder-change.svelte";

  let {
    found,
    usesStandIns = false,
    isBusy,
    onUse,
    onCancel,
  }: {
    found: FoundHome | undefined;
    usesStandIns?: boolean;
    isBusy: boolean;
    onUse: () => void;
    onCancel: () => void;
  } = $props();

  const shown = lastShown(() => found);

  function detailOf({ library }: FoundHome): string | undefined {
    const { series, books, lastBackupAtMs } = library;
    const date =
      lastBackupAtMs === null
        ? undefined
        : new Intl.DateTimeFormat(dateLocale(), {
            dateStyle: "long",
          }).format(lastBackupAtMs);
    if (series === null || books === null) {
      return date === undefined
        ? undefined
        : m.home_use_found_last_backup({ date });
    }
    return date === undefined
      ? m.home_use_found_detail({ series, books })
      : m.home_use_found_detail_backed_up({ series, books, date });
  }
</script>

<ConfirmDialog
  isOpen={found !== undefined}
  icon={Library}
  tone="accent"
  androidPhoneLook="choiceDialog"
  {isBusy}
  title={m.home_use_found_title()}
  confirmLabel={m.home_use_found_confirm()}
  cancelLabel={m.home_use_found_cancel()}
  onConfirm={onUse}
  {onCancel}
>
  {#if shown.current !== undefined}
    <FolderWell
      title={usesStandIns
        ? placeStandIn(shown.current.location)
        : shown.current.location}
      detail={detailOf(shown.current)}
    />
    <p
      class="text-footnote text-muted max-medium:text-label android:text-label"
    >
      {m.home_use_found_body()}
    </p>
  {/if}
</ConfirmDialog>
