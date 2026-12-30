<script lang="ts">
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { STACKS_CONFIRM_ON_TOP } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import DialogActionPair from "#lib/page/DialogActionPair.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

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

  let typed = $derived(tag?.label ?? "");
  const fieldId = $props.id();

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
    wideClass="inset-none m-auto flex flex-col gap-md overflow-hidden rounded-panel border border-dialog-edge bg-dialog p-lg text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit"
    phoneClass="inset-bs-sheet-top block-auto"
    onDismiss={onClose}
  >
    {#snippet children(view)}
      {#if !usesStandIns}
        <div
          class={[
            "flex flex-col gap-md",
            view === "wide" ? "" : "px-sheet-inline pbs-md pbe-sheet-bottom",
          ]}
        >
          <DialogTitle class="text-title font-bold">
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
            class="flex-none rounded-shadcn-control border border-field bg-input-fill px-md text-label shadow-raised block-pointer-button touch:text-body touch:block-touch-target"
          />
          {#if failure !== undefined && failure.name === typed.trim()}
            <InlineProblem message={failure.message} />
          {/if}
          <div
            class={["flex gap-sm", STACKS_CONFIRM_ON_TOP]}
            {@attach marksActionRow}
          >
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
