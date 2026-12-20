<script lang="ts">
  import { Eraser } from "@lucide/svelte";

  import CoverImage from "#lib/library/CoverImage.svelte";
  import type { CoverUrl } from "#lib/library/cover-url.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import ConfirmDialog from "#lib/page/ConfirmDialog.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { ChangedField } from "./detail-edits.ts";
  import { changedWording } from "./detail-wording.ts";
  import type { EditedSeries } from "./edited-series.ts";

  let {
    isOpen,
    series,
    title,
    changed,
    coverUrl,
    holdsBackHistory,
    onDiscard,
    onKeepEditing,
  }: {
    isOpen: boolean;
    series: EditedSeries;
    title: string;
    changed: readonly ChangedField[];
    coverUrl: CoverUrl;
    holdsBackHistory?: boolean | undefined;
    onDiscard: () => void;
    onKeepEditing: () => void;
  } = $props();

  const iosPhone = new IosPhone();
  const askedTitle = lastShown(() => (isOpen ? title : undefined));
</script>

<ConfirmDialog
  {isOpen}
  {holdsBackHistory}
  icon={Eraser}
  title={m.edit_details_discard_title()}
  confirmLabel={m.edit_details_discard()}
  cancelLabel={m.edit_details_keep_editing()}
  onConfirm={onDiscard}
  onCancel={onKeepEditing}
  phoneLook="dialog"
  macLook="destructiveAlert"
  iosPhoneLook="actionSheet"
>
  {#if iosPhone.isOn}
    <span>{changedWording(changed)}</span>
  {:else}
    <span
      class="flex items-center gap-md rounded-card bg-well p-md android:max-medium:mbe-xs android:max-medium:bg-native-card macos:gap-native-dialog-plate-gap macos:bg-native-button-secondary macos:p-native-dialog-plate-padding"
    >
      <span
        class="relative aspect-cover shrink-0 overflow-hidden rounded-list-cover bg-chip inline-confirm-cover android:max-medium:inline-android-confirm-cover macos:rounded-native-dialog-plate-cover macos:inline-native-dialog-plate-cover"
      >
        <CoverImage cover={series.cover} {coverUrl} />
      </span>
      <span class="flex flex-col min-inline-none">
        <span
          class="truncate text-callout font-semibold max-medium:text-body android:max-medium:font-regular android:max-medium:text-foreground"
        >
          {askedTitle.current ?? title}
        </span>
        <span
          class="text-footnote text-muted android:max-medium:text-native-row-subtitle android:max-medium:tracking-native-row-subtitle"
        >
          {changedWording(changed)}
        </span>
      </span>
    </span>
  {/if}
  <span
    class="text-label text-muted max-medium:text-body android:max-medium:text-native-row-subtitle android:max-medium:tracking-native-row-subtitle"
  >
    {m.edit_details_discard_note()}
  </span>
</ConfirmDialog>
