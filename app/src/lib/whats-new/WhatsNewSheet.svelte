<script lang="ts">
  import { Dialog } from "bits-ui";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { cn } from "#lib/components/cn.ts";
  import {
    ANDROID_DIALOG_TITLE,
    ANDROID_SHEET_DIALOG,
    STACKS_CONFIRM_ON_TOP,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import type { ChangeKind, VersionNotes } from "#lib/ipc/bindings.ts";
  import { ANDROID_FILTER_SHEET } from "#lib/library/filter-sheet-look.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { ANDROID_LIST_HEADING } from "#lib/settings/android-flush-look.ts";

  import { firstChangeGroups } from "./change-groups.ts";
  import { CHANGE_LINE, CHANGE_LIST } from "./change-list-look.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  const MOST_NOTES_SHOWN = 5;
  const TODAYS_PANEL =
    "inset-none m-auto flex flex-col overflow-hidden rounded-panel border border-dialog-edge bg-card text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit pbs-lg linux:bg-dialog";
  const isAndroid = currentPlatform() === "android";
  const PHONE_HEADER = "max-medium:pbe-lg";
  const PHONE_BODY = "max-medium:pbe-none";

  const HEADINGS = {
    breaking: m.whats_new_kind_breaking,
    sec: m.whats_new_kind_sec,
    feat: m.whats_new_kind_feat,
    perf: m.whats_new_kind_perf,
    fix: m.whats_new_kind_fix,
  } satisfies Record<ChangeKind, () => string>;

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

  const width = new WindowWidth();
  const isWide = $derived(width.current !== "compact");

  function focusTheSheetOnPhones(event: Event): void {
    if (isWide) {
      return;
    }
    event.preventDefault();
    content?.focus();
  }
  const groups = $derived(
    shown.current === undefined
      ? []
      : firstChangeGroups(shown.current, MOST_NOTES_SHOWN),
  );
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
    onOpenAutoFocus={focusTheSheetOnPhones}
    wideClass={isAndroid ? ANDROID_SHEET_DIALOG : TODAYS_PANEL}
    phoneClass="max-block-dialog-limit"
    onDismiss={onClose}
  >
    {#snippet children(view)}
      <div class={cn(ANDROID_FILTER_SHEET.header, PHONE_HEADER)}>
        <DialogTitle
          class={isAndroid && view === "wide"
            ? ANDROID_DIALOG_TITLE
            : ANDROID_FILTER_SHEET.title}
        >
          {m.whats_new_in({ version: shown.current?.version ?? "" })}
        </DialogTitle>
      </div>
      <div class={cn(ANDROID_FILTER_SHEET.body, PHONE_BODY)}>
        {#each groups as { kind, summaries } (kind)}
          <h3 class="{ANDROID_LIST_HEADING} px-lg">{HEADINGS[kind]()}</h3>
          <ul
            dir="ltr"
            class="{CHANGE_LIST} ps-2xl pe-lg android:max-medium:ps-lg"
          >
            {#each summaries as summary, index (index)}
              <li lang="en" dir="ltr" class={CHANGE_LINE}>
                {summary}
              </li>
            {/each}
          </ul>
        {/each}
        <NoticeRoom />
      </div>
      <div
        {@attach marksActionRow}
        class={[
          "flex justify-end gap-sm px-lg pbs-sm pbe-native-sheet-foot-bottom",
          STACKS_CONFIRM_ON_TOP,
        ]}
      >
        <Button type="button" variant="plain" onclick={onSeeAll}>
          {m.whats_new_see_all()}
        </Button>
        <Button type="button" variant="primary" onclick={onClose}>
          {m.whats_new_got_it()}
        </Button>
      </div>
    {/snippet}
  </ModalContent>
</Dialog.Root>
