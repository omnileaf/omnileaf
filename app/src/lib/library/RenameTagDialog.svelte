<script lang="ts">
  import { Dialog } from "bits-ui";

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
  import DialogActionPair from "#lib/page/DialogActionPair.svelte";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  import AndroidNameDialog from "./AndroidNameDialog.svelte";
  import InlineProblem from "./InlineProblem.svelte";
  import type { RenameFailure } from "./rename-failure.ts";
  import type { ShownTag } from "./shown-tag.ts";

  let {
    tag,
    usesStandIns = false,
    failure,
    onRename,
    onClose,
  }: {
    tag: Pick<ShownTag, "name" | "label"> | undefined;
    usesStandIns?: boolean;
    failure?: RenameFailure | undefined;
    onRename: (tag: string, to: string) => void;
    onClose: () => void;
  } = $props();

  const isAndroid = currentPlatform() === "android";
  const android = alertLook("android");
  const ANDROID_PANEL = cn(
    CONTENT_DIALOG_PANEL,
    android.surface,
    ANDROID_FIELD_DIALOG,
  );
  const WIDE = isAndroid
    ? ANDROID_PANEL
    : "inset-none m-auto flex flex-col gap-md overflow-hidden rounded-panel border border-dialog-edge bg-dialog p-lg text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit linux:p-xl";

  let typed = $derived(tag?.label ?? "");
  const fieldId = $props.id();

  const problem = $derived(
    failure !== undefined && failure.name === typed.trim()
      ? failure.message
      : undefined,
  );

  function rename(): void {
    const to = typed.trim();
    if (tag === undefined || to === "" || to === tag.label) {
      onClose();
      return;
    }
    onRename(tag.name, to);
  }
</script>

<Dialog.Root
  bind:open={
    () => !usesStandIns && tag !== undefined,
    (isOpen: boolean) => {
      if (!isOpen) {
        onClose();
      }
    }
  }
>
  <ModalContent
    wideClass={WIDE}
    wideOverlayClass={isAndroid ? android.scrim : ""}
    phoneLook={isAndroid ? "dialog" : "drawer"}
    phoneClass={isAndroid ? ANDROID_PANEL : "inset-bs-sheet-top block-auto"}
    phoneOverlayClass={isAndroid ? android.scrim : ""}
    onDismiss={onClose}
  >
    {#snippet children(view)}
      {#if !usesStandIns && isAndroid}
        <AndroidNameDialog
          title={m.manage_tags_rename({ tag: tag?.label ?? "" })}
          label={m.manage_tags_tag()}
          {fieldId}
          bind:typed
          {problem}
          confirmLabel={m.manage_tags_rename_action()}
          onConfirm={rename}
          onCancel={onClose}
        />
      {:else if !usesStandIns}
        <div
          class={[
            "flex flex-col gap-md",
            view === "wide"
              ? ""
              : "overflow-y-auto px-sheet-inline pbs-md pbe-sheet-bottom min-block-none",
          ]}
        >
          <DialogTitle class="text-title font-bold linux:text-dialog-title">
            {m.manage_tags_rename({ tag: tag?.label ?? "" })}
          </DialogTitle>
          <label for={fieldId} class="text-detail font-medium">
            {m.manage_tags_tag()}
          </label>
          <Input
            id={fieldId}
            value={typed}
            oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
              typed = event.currentTarget.value;
            }}
            onkeydown={(event: KeyboardEvent) => {
              if (event.key === "Enter") {
                event.preventDefault();
                rename();
              }
            }}
            class="flex-none rounded-shadcn-control border border-field bg-input-fill px-md text-label shadow-raised block-pointer-button linux:shadow-none touch:text-body touch:block-touch-target"
          />
          {#if problem !== undefined}
            <InlineProblem message={problem} />
          {/if}
          <div class="flex gap-sm" {@attach marksActionRow}>
            <DialogActionPair>
              {#snippet cancel()}
                <Button
                  type="button"
                  look="dialog-secondary"
                  class="flex-1"
                  onclick={onClose}
                >
                  {m.library_cancel()}
                </Button>
              {/snippet}
              {#snippet confirm()}
                <Button
                  type="button"
                  look="dialog-primary"
                  class="flex-1"
                  onclick={rename}
                >
                  {m.manage_tags_rename_action()}
                </Button>
              {/snippet}
            </DialogActionPair>
          </div>
        </div>
      {/if}
    {/snippet}
  </ModalContent>
</Dialog.Root>
