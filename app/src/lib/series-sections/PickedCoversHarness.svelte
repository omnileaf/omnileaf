<script lang="ts">
  import { resolve } from "$app/paths";

  import type {
    BookSection,
    BooksShown,
    RemovalTarget,
    SeriesBook,
  } from "#lib/ipc/bindings.ts";
  import { Notices, setNotices } from "#lib/notices/notices.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { foldsChapterVolumes } from "./chapter-volumes";
  import SectionPanel from "./SectionPanel.svelte";

  let {
    books,
    furtherDown = [],
    section = "volumes",
    shown = "all",
    search = "",
    onNotConnected = () => undefined,
    removal = Promise.resolve(),
  }: {
    books: readonly SeriesBook[];
    furtherDown?: readonly SeriesBook[];
    section?: BookSection;
    shown?: BooksShown;
    search?: string;
    onNotConnected?: (book: SeriesBook) => void;
    removal?: Promise<void>;
  } = $props();

  setNotices(new Notices());

  const width = new WindowWidth();
  const phone = $derived(phoneOf(currentPlatform(), width.current));
  let removed: readonly SeriesBook["id"][] = $state([]);
  let isReadToTheEnd = $state(false);
  const isComplete = $derived(furtherDown.length === 0 || isReadToTheEnd);
  const read = $derived(isComplete ? [...books, ...furtherDown] : books);
  const left = $derived(read.filter(({ id }) => !removed.includes(id)));
</script>

<main>
  <SectionPanel
    {section}
    noted={undefined}
    view="covers"
    series={{ sections: ["volumes"], missingVolumes: [], lastVolume: null }}
    chapterVolumes={{
      counts: [],
      pageOf: (volume) =>
        resolve("/(app)/series/[id]/volume/[volume]", {
          id: "harness",
          volume: String(volume),
        }),
      booksOf: () => Promise.resolve(undefined),
    }}
    direction="ascending"
    {shown}
    {search}
    books={{
      list: { kind: "loaded", items: left, isComplete },
      loadMore: () => Promise.resolve(),
      loadAll: () => {
        isReadToTheEnd = true;
        return Promise.resolve();
      },
    }}
    usesStandIns={false}
    onMark={() => Promise.resolve(true)}
    bookCommands={{
      bookmark: () => Promise.resolve({ newlyBookmarked: [], failed: false }),
      removeBookmarks: () => Promise.resolve([]),
      showFile: () => undefined,
      remove: async (targets: RemovalTarget[]) => {
        await removal;
        removed = targets.flatMap((target) =>
          target.kind === "book" ? [target.id] : [],
        );
        return {
          removedSeries: 0,
          removedBooks: targets.length,
          files: [],
        };
      },
    }}
    {onNotConnected}
    foldsVolumes={foldsChapterVolumes(currentPlatform(), width.current)}
    emptyLook={phone}
    onClearSearch={() => undefined}
    onShowAll={() => undefined}
  >
    <p>The books as rows</p>
  </SectionPanel>
</main>
