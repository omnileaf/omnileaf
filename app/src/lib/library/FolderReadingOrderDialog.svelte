<script lang="ts">
  import { Check } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import {
    RadioGroup,
    RadioGroupItem,
  } from "#lib/components/ui/radio-group/index.ts";
  import type { LibraryFolder } from "#lib/ipc/bindings.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksAndroidPhoneActionRow } from "#lib/notices/toast-room.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    folderReadingOrder,
    type FolderReadingOrder,
    saveFolderReadingOrder,
  } from "./folder-reading-order.ts";
  import FolderWell from "./FolderWell.svelte";

  let {
    folder,
    name,
    onClose,
    onSave,
    onCloseAutoFocus,
  }: {
    folder: LibraryFolder["id"];
    name: string;
    onClose: () => void;
    onSave: () => void;
    onCloseAutoFocus: (event: Event) => void;
  } = $props();

  const choices = [
    "global",
    "automatic",
    "rightToLeft",
    "leftToRight",
    "longStrip",
  ] as const;
  const title = {
    global: m.folder_order_global,
    automatic: m.folder_order_automatic,
    rightToLeft: m.folder_order_manga,
    leftToRight: m.folder_order_comics,
    longStrip: m.folder_order_vertical,
  };
  const detail = {
    global: m.folder_order_global_hint,
    automatic: m.folder_order_automatic_hint,
    rightToLeft: m.folder_order_manga_hint,
    leftToRight: m.folder_order_comics_hint,
    longStrip: m.folder_order_vertical_hint,
  };
  const CHECK_SIZE = 18;
  let choice: FolderReadingOrder = $derived(
    folderReadingOrder(folder) ?? "global",
  );

  function save(): void {
    if (choice !== (folderReadingOrder(folder) ?? "global")) {
      saveFolderReadingOrder(folder, choice);
    }
    onSave();
  }
</script>

<Dialog.Root
  open={true}
  onOpenChange={(open) => {
    if (!open) onClose();
  }}
>
  <ModalContent
    wideClass="inset-none m-auto flex flex-col gap-lg overflow-hidden rounded-panel border border-dialog-edge bg-card p-sheet-inline text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit"
    phoneClass="gap-lg rounded-ss-confirm-sheet rounded-se-confirm-sheet px-sheet-inline pbe-page-bottom max-block-dialog-limit"
    onDismiss={onClose}
    {onCloseAutoFocus}
  >
    <DialogTitle
      class="text-dialog-title font-bold max-medium:text-sheet-title"
    >
      {m.folder_order_title()}
    </DialogTitle>
    <div class="overflow-auto min-block-none">
      <div class="flex flex-col gap-md">
        <FolderWell title={name} />
        <Dialog.Description class="text-dialog-body text-muted">
          {m.folder_order_intro()}
        </Dialog.Description>
        <RadioGroup
          options={choices}
          chosen={choice}
          onChoose={(value: FolderReadingOrder) => {
            choice = value;
          }}
          aria-label={m.folder_order_title()}
          class="flex flex-col gap-xs p-xs"
        >
          {#each choices as option (option)}
            <RadioGroupItem
              value={option}
              class="flex items-center justify-between gap-sm rounded-control border border-border px-md py-xs text-start min-block-touch-target aria-checked:border-accent aria-checked:bg-well"
            >
              <span class="flex flex-col">
                <span class="text-body font-semibold">{title[option]()}</span>
                <span class="text-footnote text-muted">{detail[option]()}</span>
              </span>
              {#if choice === option}
                <Check
                  size={CHECK_SIZE}
                  aria-hidden="true"
                  class="shrink-0 text-accent"
                />
              {/if}
            </RadioGroupItem>
          {/each}
        </RadioGroup>
      </div>
      <NoticeRoom />
    </div>
    <div
      {@attach marksAndroidPhoneActionRow}
      class="flex flex-wrap justify-end gap-sm"
    >
      <Button look="dialog-secondary" onclick={onClose}>
        {m.library_cancel()}
      </Button>
      <Button look="dialog-primary" onclick={save}>
        {m.folder_order_save()}
      </Button>
    </div>
  </ModalContent>
</Dialog.Root>
