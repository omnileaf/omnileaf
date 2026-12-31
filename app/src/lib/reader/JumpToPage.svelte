<script lang="ts">
  import { Dialog } from "bits-ui";
  import { tick, untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    alertLook,
    ANDROID_FIELD_DIALOG,
    CONTENT_DIALOG_PANEL,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import {
    OUTLINED_FIELD_CONTROL,
    OutlinedField,
  } from "#lib/components/ui/outlined-field/index.ts";
  import { marksAndroidPhoneActionRow } from "#lib/notices/toast-room.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import { keepsFieldWhole } from "#lib/page/field-room.ts";
  import {
    followKeyboard,
    showsFieldOverKeyboard,
  } from "#lib/page/keyboard-inset.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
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

  const FIELD =
    "flex-none rounded-shadcn-control border border-field bg-input-fill px-md py-sm text-body min-block-touch-target focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-danger";

  const id = $props.id();
  const platform = currentPlatform();
  const isAndroid = platform === "android";
  const isApple = platform === "ios";
  const androidAlert = alertLook("android");
  const phone = new AndroidPhoneEitherWay();
  const look = $derived(jumpToPageLook(platform, phone));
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

  function followsKeyboard(): (() => void) | undefined {
    const viewport = window.visualViewport;
    return isOpen && viewport !== null && isApple
      ? followKeyboard(viewport, document.documentElement)
      : undefined;
  }
  $effect(followsKeyboard);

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

{#snippet pageInput(className: ClassValue)}
  <Input
    bind:ref={input}
    {id}
    value={typed}
    type="text"
    inputmode="numeric"
    autocomplete="off"
    aria-describedby={isInvalid ? `${id}-error` : `${id}-range`}
    aria-invalid={isInvalid}
    class={className}
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      typed = event.currentTarget.value;
      isInvalid = false;
    }}
  />
{/snippet}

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
    wideClass={isAndroid
      ? cn(CONTENT_DIALOG_PANEL, androidAlert.surface, ANDROID_FIELD_DIALOG)
      : CONTENT_DIALOG_PANEL}
    wideOverlayClass={isAndroid ? androidAlert.scrim : ""}
    phoneClass="gap-lg overflow-y-auto ps-sheet-start pe-sheet-end pbe-page-bottom medium:ps-android-sheet-start medium:pe-android-sheet-end {look.sheet}"
    onDismiss={onClose}
    onOpenAutoFocus={focusInput}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      onReturnFocus(outcome);
    }}
  >
    <div bind:this={content} {@attach overKeyboard} class={look.content}>
      <DialogTitle bind:ref={title} class={look.title}>
        {m.reader_jump_to_page()}
      </DialogTitle>
      <form class={look.form} onsubmit={submit}>
        <div
          {@attach look.scrollsUnderTheTitle && keepsFieldWhole}
          class={look.field}
        >
          {#if look.isOutlined}
            <OutlinedField
              label={m.reader_jump_page_number()}
              labelFor={id}
              labelClass="bg-dialog"
              isEmpty={typed === ""}
              {isInvalid}
            >
              {@render pageInput(OUTLINED_FIELD_CONTROL)}
            </OutlinedField>
          {:else}
            <label
              bind:this={label}
              for={id}
              class={["text-label font-medium", look.wholeRow]}
            >
              {m.reader_jump_page_number()}
            </label>
            <div class={look.holder}>
              {@render pageInput([FIELD, look.input])}
            </div>
          {/if}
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
            {...look.isOutlined
              ? androidAlert.buttons.cancel
              : { look: "confirm-cancel" as const }}
            class={look.cancel}
            onclick={onClose}
          >
            {m.library_cancel()}
          </Button>
          <Button
            type="submit"
            {...look.isOutlined
              ? androidAlert.buttons.confirm
              : { look: "dialog-primary" as const }}
            class={look.submit}
            onmousedown={keepFieldFocused}
          >
            {m.reader_jump_page_submit()}
          </Button>
        </div>
      </form>
    </div>
  </ModalContent>
</Dialog.Root>
