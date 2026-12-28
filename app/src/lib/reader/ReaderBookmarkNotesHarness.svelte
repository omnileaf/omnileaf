<script lang="ts">
  import { untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import type { Platform } from "#lib/ipc/bindings.ts";

  import type { NoteDraft } from "./bookmark-note-drafts.svelte.ts";
  import { ReaderChrome, setReaderChrome } from "./reader-chrome.svelte.ts";
  import type { BookmarkNotes } from "./reader-bookmarks.svelte.ts";
  import ReaderBookmarkNotes from "./ReaderBookmarkNotes.svelte";

  const PAGE = 47;
  const PAGES_IN_BOOK = 72;

  function thumbnailOf(index: number): string {
    return `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' id='page-${String(index)}'/>`;
  }

  let { platform, pages }: { platform: Platform; pages: readonly number[] } =
    $props();

  setReaderChrome(untrack(() => new ReaderChrome(platform)));

  let draft: NoteDraft | undefined = $state();
  const notes: BookmarkNotes = {
    version: () => undefined,
    draft: (page) => (page === PAGE ? draft : undefined),
    edit: (_page, text) => {
      draft = { text, status: "editing" };
    },
    discard: () => {
      draft = undefined;
    },
    isRestoring: () => false,
    read: (page) =>
      Promise.resolve({ status: "ok", data: `Note ${String(page + 1)}` }),
    save: () => undefined,
  };
</script>

<main class="bg-background p-lg">
  <ReaderBookmarkNotes
    {notes}
    pages={new SvelteSet(pages)}
    page={PAGE}
    pageCount={PAGES_IN_BOOK}
    thumbnail={thumbnailOf}
    pending={() => false}
    onJump={() => undefined}
    onRemove={() => undefined}
  />
</main>
