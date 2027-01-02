<script lang="ts">
  import { untrack } from "svelte";

  import ChangeCover from "#lib/change-cover/ChangeCover.svelte";
  import { CoverChange } from "#lib/change-cover/cover-change.svelte.ts";
  import {
    type CoverSource,
    sideReadFirst,
  } from "#lib/change-cover/cover-source.ts";
  import { setsSeriesCover } from "#lib/change-cover/set-series-cover.ts";
  import type { OpenedBook, ReadingDirection } from "#lib/ipc/bindings.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { isAndroidTablet } from "#lib/page/breakpoints.ts";

  import type { PageShare } from "./page-rotation.ts";
  import type { Spread } from "./spreads.ts";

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

  function sourceOf(index: number, shown?: PageShare): CoverSource | undefined {
    const page = book.pages[index];
    return page === undefined
      ? undefined
      : {
          kind: "page",
          path: page.path,
          size: page.size ?? undefined,
          startsAt: sideReadFirst(direction),
          shown,
        };
  }

  /** Places a page as its series' cover, from the part of it on the screen where only one is. */
  export function place(index: number, shown?: PageShare): void {
    const source = sourceOf(index, shown);
    if (source !== undefined) {
      change.place(source);
    }
  }

  /** Places the page read first of two side by side on a tablet, with the other one to change to. */
  export function placeSpread([first, second]: Spread): boolean {
    if (!isAndroidTablet() || first === undefined || second === undefined) {
      return false;
    }
    const [one, other] = [sourceOf(first), sourceOf(second)];
    if (one === undefined || other === undefined) {
      return false;
    }
    change.place(
      one,
      sideReadFirst(direction) === "left"
        ? { left: one, right: other }
        : { left: other, right: one },
    );
    return true;
  }

  export function goBack(): void {
    change.goBack();
  }
</script>

<ChangeCover {change} {onReturnFocus} />
