<script lang="ts">
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { CONTENT_DIALOG_PANEL } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    isOpen,
    pageCount,
    onJump,
    onClose,
    onReturnFocus,
  }: {
    isOpen: boolean;
    pageCount: number;
    onJump: (index: number) => void;
    onClose: () => void;
    onReturnFocus: () => void;
  } = $props();

  const id = $props.id();
  let input: HTMLInputElement | null = $state(null);
  let isInvalid = $state(false);

  function focusInput(event: Event): void {
    event.preventDefault();
    isInvalid = false;
    if (input !== null) {
      input.value = "";
      input.focus();
    }
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    const entered = input?.value.trim() ?? "";
    const page = Number(entered);
    if (!/^\d+$/u.test(entered) || page < 1 || page > pageCount) {
      isInvalid = true;
      input?.focus();
      return;
    }
    onJump(page - 1);
  }
</script>

<Dialog.Root
  open={isOpen}
  onOpenChange={(open) => {
    if (!open) {
      onClose();
    }
  }}
>
  <ModalContent
    wideClass={CONTENT_DIALOG_PANEL}
    phoneClass="gap-lg overflow-y-auto px-sheet-inline pbe-page-bottom"
    onDismiss={onClose}
    onOpenAutoFocus={focusInput}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      onReturnFocus();
    }}
  >
    <DialogTitle
      class="text-dialog-title font-bold max-medium:text-sheet-title"
    >
      {m.reader_jump_to_page()}
    </DialogTitle>
    <form class="flex flex-col gap-lg overflow-y-auto p-xs" onsubmit={submit}>
      <div class="flex flex-col gap-xs">
        <label for={id} class="text-label font-medium">
          {m.reader_jump_page_number()}
        </label>
        <Input
          bind:ref={input}
          {id}
          type="text"
          inputmode="numeric"
          autocomplete="off"
          aria-describedby="{id}-range"
          aria-invalid={isInvalid}
          class="flex-none rounded-shadcn-control border border-field bg-input-fill px-md py-sm text-body min-block-touch-target focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-danger"
          oninput={() => {
            isInvalid = false;
          }}
        />
        <p
          id="{id}-range"
          role={isInvalid ? "alert" : undefined}
          class={["text-small", isInvalid ? "text-danger" : "text-muted"]}
        >
          {m.reader_jump_page_range({ count: pageCount })}
        </p>
      </div>
      <div class="flex flex-wrap justify-end gap-sm">
        <Button type="button" look="confirm-cancel" onclick={onClose}>
          {m.library_cancel()}
        </Button>
        <Button type="submit" look="dialog-primary">
          {m.reader_jump_page_submit()}
        </Button>
      </div>
    </form>
  </ModalContent>
</Dialog.Root>
