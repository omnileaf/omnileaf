<script lang="ts">
  import { Sparkles } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { CONTENT_DIALOG_PANEL } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import type { VersionNotes } from "#lib/ipc/bindings.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import HeaderBadge from "#lib/page/HeaderBadge.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { keepScrolledByKeyboard } from "#lib/page/scrolled-by-keyboard.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { firstChangeGroups } from "./change-groups.ts";
  import { KIND_HEADINGS, MOST_NOTES_SHOWN } from "./kind-headings.ts";
  import NotesCard from "./NotesCard.svelte";

  const PANEL = cn(CONTENT_DIALOG_PANEL, "inline-notes-dialog");

  let {
    notes,
    onSeeAll,
    onClose,
  }: {
    notes: VersionNotes | undefined;
    onSeeAll: () => void;
    onClose: () => void;
  } = $props();

  const shown = lastShown(() => notes);
  let content: HTMLElement | null = $state(null);

  const groups = $derived(
    shown.current === undefined
      ? []
      : firstChangeGroups(shown.current, MOST_NOTES_SHOWN),
  );

  function focusTheDialog(event: Event): void {
    event.preventDefault();
    content?.focus();
  }
</script>

<Dialog.Root
  bind:open={
    () => notes !== undefined,
    (isOpen: boolean) => {
      if (!isOpen) {
        onClose();
      }
    }
  }
>
  <ModalContent
    bind:ref={content}
    onOpenAutoFocus={focusTheDialog}
    wideClass={PANEL}
    phoneLook="dialog"
    phoneClass={PANEL}
    onDismiss={onClose}
  >
    <div class="flex items-center gap-md">
      <HeaderBadge icon={Sparkles} look="header-quiet" />
      <DialogTitle class="text-dialog-title font-bold wrap-anywhere">
        {m.whats_new_in({ version: shown.current?.version ?? "" })}
      </DialogTitle>
    </div>
    <div
      {@attach keepScrolledByKeyboard}
      class="-m-sm flex flex-col gap-lg overflow-y-auto p-sm min-block-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent"
    >
      {#each groups as { kind, summaries } (kind)}
        <NotesCard heading={KIND_HEADINGS[kind]()} place="dialog" {summaries} />
      {/each}
      <NoticeRoom />
    </div>
    <div {@attach marksActionRow} class="flex flex-wrap justify-end gap-sm">
      <Button look="dialog-secondary" class="text-label" onclick={onSeeAll}>
        {m.whats_new_see_all()}
      </Button>
      <Button look="dialog-primary" class="text-label" onclick={onClose}>
        {m.whats_new_got_it()}
      </Button>
    </div>
  </ModalContent>
</Dialog.Root>
