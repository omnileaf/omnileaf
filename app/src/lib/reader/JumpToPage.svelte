<script lang="ts">
  import { Dialog } from "bits-ui";
  import { tick, untrack } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { CONTENT_DIALOG_PANEL } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import { marksAndroidPhoneActionRow } from "#lib/notices/toast-room.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import { showsFieldOverKeyboard } from "#lib/page/keyboard-inset.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { jumpToPageLook } from "./jump-to-page-look.ts";
  import {
    keepsTypingInView,
    showTyping,
    type TypingRows,
  } from "./typing-in-view.ts";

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
    onReturnFocus: (outcome: "jumped" | "cancelled") => void;
  } = $props();

  const id = $props.id();
  const phone = new AndroidPhoneEitherWay();
  const look = $derived(jumpToPageLook(phone));
  let input: HTMLInputElement | null = $state(null);
  let content: HTMLElement | null = $state(null);
  let title: HTMLElement | null = $state(null);
  let label: HTMLElement | null = $state(null);
  let wrong: HTMLElement | null = $state(null);
  let actions: HTMLElement | null = $state(null);
  let typed = $state("");
  let isInvalid = $state(false);
  let outcome: "jumped" | "cancelled" = "cancelled";
  const count = $derived(
    new Intl.NumberFormat(getLocale(), { useGrouping: false }).format(
      pageCount,
    ),
  );

  function startAfresh(): void {
    typed = "";
    isInvalid = false;
    outcome = "cancelled";
  }

  $effect.pre(() => {
    if (isOpen) {
      untrack(startAfresh);
    }
  });

  function typing(): TypingRows {
    return {
      rows: [title, label, input],
      needed: [input, actions, isInvalid ? wrong : null],
    };
  }

  const overKeyboard = $derived(
    look.scrollsAsOne ? keepsTypingInView(typing) : showsFieldOverKeyboard,
  );

  async function showWhatIsWrong(): Promise<void> {
    await tick();
    if (look.scrollsAsOne && content !== null) {
      showTyping(content, typing());
    }
  }

  function focusInput(event: Event): void {
    event.preventDefault();
    input?.focus();
  }

  /** Android may leave its keyboard closed once a button takes the focus, however soon the field has it again. */
  function keepFieldFocused(event: MouseEvent): void {
    event.preventDefault();
  }

  function submit(event: SubmitEvent): void {
    event.preventDefault();
    const entered = typed.trim();
    const page = Number(entered);
    if (!/^\d+$/u.test(entered) || page < 1 || page > pageCount) {
      isInvalid = true;
      input?.focus();
      input?.select();
      void showWhatIsWrong();
      return;
    }
    outcome = "jumped";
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
    keepsPhoneForm
    wideClass={CONTENT_DIALOG_PANEL}
    phoneClass="gap-lg overflow-y-auto ps-sheet-start pe-sheet-end pbe-page-bottom medium:ps-android-sheet-start medium:pe-android-sheet-end {look.sheet}"
    onDismiss={onClose}
    onOpenAutoFocus={focusInput}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      onReturnFocus(outcome);
    }}
  >
    <div bind:this={content} {@attach overKeyboard} class={look.content}>
      <DialogTitle bind:ref={title} class={["font-bold", look.title]}>
        {m.reader_jump_to_page()}
      </DialogTitle>
      <form class={look.form} onsubmit={submit}>
        <div class={look.field}>
          <label
            bind:this={label}
            for={id}
            class={["text-label font-medium", look.wholeRow]}
          >
            {m.reader_jump_page_number()}
          </label>
          <Input
            bind:ref={input}
            {id}
            value={typed}
            type="text"
            inputmode="numeric"
            autocomplete="off"
            aria-describedby={isInvalid ? `${id}-error` : `${id}-range`}
            aria-invalid={isInvalid}
            class={[
              "flex-none rounded-shadcn-control border border-field bg-input-fill px-md py-sm text-body min-block-touch-target focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-danger",
              look.input,
            ]}
            oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
              typed = event.currentTarget.value;
              isInvalid = false;
            }}
          />
          <p
            id="{id}-range"
            class={[
              "text-small text-muted",
              look.underTheField,
              isInvalid && look.toldRange,
            ]}
          >
            {m.reader_jump_page_range({ count })}
          </p>
          <p
            bind:this={wrong}
            id="{id}-error"
            role="alert"
            class={["text-small text-danger empty:sr-only", look.underTheField]}
          >
            {isInvalid ? m.reader_jump_page_invalid({ count }) : ""}
          </p>
        </div>
        <div
          bind:this={actions}
          {@attach marksAndroidPhoneActionRow}
          class={["flex gap-sm", look.actions]}
        >
          <Button
            type="button"
            look="confirm-cancel"
            class={look.cancel}
            onclick={onClose}
          >
            {m.library_cancel()}
          </Button>
          <Button
            type="submit"
            look="dialog-primary"
            onmousedown={keepFieldFocused}
          >
            {m.reader_jump_page_submit()}
          </Button>
        </div>
      </form>
    </div>
  </ModalContent>
</Dialog.Root>
