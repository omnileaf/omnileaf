<script lang="ts">
  import {
    BookOpen,
    FileExclamationPoint,
    FolderOpen,
    TriangleAlert,
  } from "@lucide/svelte";
  import { onMount, untrack } from "svelte";

  import {
    Alert,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import type { BookDamage, OpenedBook, Platform } from "#lib/ipc/bindings.ts";
  import { emptyPageWidth } from "#lib/page/action-group.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import {
    bookProblemLook,
    KIT_BUTTON_ICON_SIZE,
    problemActionGroup,
  } from "#lib/page/problem-look.ts";
  import { showFileLabel } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";

  import BookBackNav from "./BookBackNav.svelte";
  import type { ReaderWayBack } from "./reader-way-back.ts";
  import { settingsKeyOf } from "./earlier-series.ts";
  import ReaderIcon from "./ReaderIcon.svelte";
  import ProblemHeading from "./ProblemHeading.svelte";
  import { PROBLEM_TEXT, problemLayout } from "./problem-heading.ts";
  import { TODAYS_PROBLEM_ACTIONS } from "./problem-actions.ts";
  import { readerSettings } from "./reader-settings.svelte.ts";

  const BUTTON_ICON_SIZE = 16;

  let {
    book,
    damage,
    platform,
    onRead,
    onLeave,
    onShowFile,
    wayBack,
    onBack,
  }: {
    book: OpenedBook;
    damage: BookDamage;
    platform: Platform;
    onRead: () => void;
    onLeave?: (id: OpenedBook["id"], generation: number) => void;
    onShowFile: (() => void) | undefined;
    wayBack: ReaderWayBack;
    onBack: () => Promise<void>;
  } = $props();

  let continued = false;
  onMount(() => {
    const { id, generation } = book;
    return () => {
      if (!continued) {
        onLeave?.(id, generation ?? 0);
      }
    };
  });

  const settings = untrack(() => readerSettings(settingsKeyOf(book)));
  const readable = $derived(book.pages.length);
  const showFile = $derived(showFileLabel(platform));
  const width = new WindowWidth();
  const drawnFor = $derived(emptyPageWidth(platform, width.current));
  const layout = $derived(problemLayout(platform, drawnFor));
  const look = $derived(bookProblemLook(platform, drawnFor));
  const actions = $derived(
    problemActionGroup(platform, drawnFor, TODAYS_PROBLEM_ACTIONS),
  );
</script>

<main
  data-theme={settings.look.controls === "dark" ? "dark" : undefined}
  data-ground="grouped"
  class="flex flex-col bg-background text-foreground min-block-dvh touch:bg-native-grouped-ground"
>
  <BookBackNav
    {platform}
    {wayBack}
    {onBack}
    place={{
      id: book.id,
      title: book.title,
      kind: book.kind,
      numbers: book.numbers,
      series: book.series,
      seriesNumber: book.seriesNumber,
      seriesTitle: book.seriesTitle,
      isInLibrary: book.isInLibrary,
    }}
  />
  <div
    class="ms-safe-start me-safe-end flex flex-1 items-center justify-center px-md pbe-xl expanded:px-xl android:max-medium:px-lg android:max-medium:pbs-sm android:max-medium:pbe-android-problem-foot"
  >
    <section
      class="flex flex-col gap-lg inline-full max-inline-damaged-book android:max-medium:gap-android-problem-gap"
    >
      <ProblemHeading
        icon={FileExclamationPoint}
        kitIcon={look.hasKitIcons ? "file-exclamation-point" : undefined}
        {layout}
        {look}
        tone="warning"
      >
        {m.reader_damaged_title({ title: book.title })}
      </ProblemHeading>
      <p class={[look.text.lead, PROBLEM_TEXT[layout]]}>
        {m.reader_damaged_count({
          readable,
          promised: damage.promisedPages,
        })}
      </p>
      <Alert
        tone={look.noticeTone}
        icon={TriangleAlert}
        iconName="triangle-alert"
        role="alert"
        class={look.notice}
      >
        <AlertTitle class={look.text.noticeTitle}>
          {m.reader_damaged_ends_early({
            first: readable + 1,
            last: damage.promisedPages,
          })}
        </AlertTitle>
        <AlertDescription class={look.text.noticeBody}>
          {m.reader_damaged_ends_early_body()}
        </AlertDescription>
      </Alert>
      <div class={actions.group}>
        <button
          type="button"
          class={actions.main}
          onclick={() => {
            continued = true;
            onRead();
          }}
        >
          <ReaderIcon
            name="book-open"
            fallback={BookOpen}
            isKit={look.hasKitIcons}
            size={BUTTON_ICON_SIZE}
            kitSize={KIT_BUTTON_ICON_SIZE}
          />
          {m.reader_read_pages_that_work({ count: readable })}
        </button>
        {#if onShowFile !== undefined}
          <button type="button" class={actions.other} onclick={onShowFile}>
            <ReaderIcon
              name="folder-open"
              fallback={FolderOpen}
              isKit={look.hasKitIcons}
              size={BUTTON_ICON_SIZE}
              kitSize={KIT_BUTTON_ICON_SIZE}
            />
            {showFile}
          </button>
        {/if}
      </div>
    </section>
  </div>
</main>
