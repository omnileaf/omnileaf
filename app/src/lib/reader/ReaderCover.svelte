<script lang="ts">
  import { untrack } from "svelte";

  import ChangeCover from "#lib/change-cover/ChangeCover.svelte";
  import { CoverChange } from "#lib/change-cover/cover-change.svelte.ts";
  import { sideReadFirst } from "#lib/change-cover/cover-source.ts";
  import { setsSeriesCover } from "#lib/change-cover/set-series-cover.ts";
  import type { OpenedBook, ReadingDirection } from "#lib/ipc/bindings.ts";
  import { getNotices } from "#lib/notices/notices.ts";

  import type { PageShare } from "./page-rotation.ts";

  let {
    book,
    direction,
    isOffered,
    onOpenChange,
    onReturnFocus,
  }: {
    book: OpenedBook;
    direction: ReadingDirection;
    isOffered: boolean;
    onOpenChange: (isOpen: boolean) => void;
    onReturnFocus: () => void;
  } = $props();

  const notices = getNotices();
  const change = new CoverChange(
    () =>
      isOffered
        ? {
            id: book.series,
            bookCount: 1,
            hasManySections: false,
            isOutOfReach: false,
            showsChosen: false,
            direction,
          }
        : undefined,
    notices,
    setsSeriesCover(() => book.series, notices),
  );
  const isOpen = $derived(change.steps.length > 0);

  let wasOpen = false;
  $effect(() => {
    if (isOpen !== wasOpen) {
      wasOpen = isOpen;
      untrack(() => {
        onOpenChange(isOpen);
      });
    }
  });

  /** Places a page as its series' cover, from the part of it on the screen where only one is. */
  export function place(index: number, shown?: PageShare): void {
    const page = book.pages[index];
    if (page !== undefined) {
      change.place({
        kind: "page",
        path: page.path,
        size: page.size ?? undefined,
        startsAt: sideReadFirst(direction),
        shown,
      });
    }
  }

  export function goBack(): void {
    change.goBack();
  }
</script>

<ChangeCover {change} {onReturnFocus} />
