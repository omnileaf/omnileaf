<script lang="ts">
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    alertLook,
    ANDROID_DIALOG_TITLE,
    ANDROID_SHEET_DIALOG,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import type { BooksShown, SortDirection } from "#lib/ipc/bindings.ts";
  import {
    ANDROID_FILTER_HEADING,
    ANDROID_FILTER_SHEET,
  } from "#lib/library/filter-sheet-look.ts";
  import FilterSetting from "#lib/library/FilterSetting.svelte";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import {
    type SortAndFilter,
    DIRECTIONS,
    EVERY_BOOK_IN_ORDER,
    orderLabels,
    SHOWN_LABELS,
    SHOWN_OPTIONS,
  } from "#lib/series/book-listing.ts";

  const dialog = alertLook("android");

  let {
    listing,
    isOpen,
    onChoose,
    onClose,
  }: {
    listing: SortAndFilter;
    isOpen: boolean;
    onChoose: (listing: SortAndFilter) => void;
    onClose: () => void;
  } = $props();
</script>

<Dialog.Root
  bind:open={
    () => isOpen,
    (isNowOpen: boolean) => {
      if (!isNowOpen) {
        onClose();
      }
    }
  }
>
  <ModalContent
    phoneClass="max-block-dialog-limit"
    wideClass={ANDROID_SHEET_DIALOG}
    wideOverlayClass={dialog.scrim}
    onDismiss={onClose}
  >
    {#snippet children(view)}
      <div class={ANDROID_FILTER_SHEET.header}>
        <DialogTitle
          class={view === "wide"
            ? `flex-1 ${ANDROID_DIALOG_TITLE}`
            : ANDROID_FILTER_SHEET.title}
        >
          {m.library_filter_and_sort()}
        </DialogTitle>
        <Button
          type="button"
          variant="plain"
          onclick={() => {
            onChoose(EVERY_BOOK_IN_ORDER);
          }}
        >
          {m.library_reset()}
        </Button>
      </div>
      <Dialog.Description
        class="{ROW_SUBTITLE_TYPE} ps-lg pe-lg pbe-sm text-muted"
      >
        {m.series_sort_and_filter_lead()}
      </Dialog.Description>
      <div class={ANDROID_FILTER_SHEET.footlessBody}>
        <h3 class={ANDROID_FILTER_HEADING}>{m.library_sort()}</h3>
        <FilterSetting
          label={m.library_sort_order()}
          options={DIRECTIONS}
          labels={orderLabels("android")}
          chosen={listing.direction}
          onChoose={(direction: SortDirection) => {
            onChoose({ shown: listing.shown, direction });
          }}
        />
        <h3 class={ANDROID_FILTER_HEADING}>{m.library_filter()}</h3>
        <FilterSetting
          label={m.series_show()}
          options={SHOWN_OPTIONS}
          labels={SHOWN_LABELS}
          chosen={listing.shown}
          onChoose={(shown: BooksShown) => {
            onChoose({ direction: listing.direction, shown });
          }}
        />
        <p class="{ROW_SUBTITLE_TYPE} py-sm ps-lg pe-xl text-muted">
          {m.series_gaps_with_all_only()}
        </p>
        <NoticeRoom />
      </div>
    {/snippet}
  </ModalContent>
</Dialog.Root>
