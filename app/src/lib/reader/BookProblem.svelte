<script lang="ts">
  import {
    ArrowLeft,
    FileX,
    FolderOpen,
    FolderSearch,
    Library,
    type LucideProps,
    TriangleAlert,
    Unplug,
  } from "@lucide/svelte";
  import { type Component, untrack } from "svelte";

  import { resolve } from "$app/paths";
  import { cn } from "#lib/components/cn.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import {
    Empty,
    EmptyDescription,
    EmptyMedia,
  } from "#lib/components/ui/empty/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { BookPlace, Platform } from "#lib/ipc/bindings.ts";
  import { emptyPageWidth } from "#lib/page/action-group.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import {
    bookProblemLook,
    EMPTY_BODY_TYPE,
    EMPTY_TITLE_TYPE,
    KIT_BUTTON_ICON_SIZE,
    problemActionGroup,
  } from "#lib/page/problem-look.ts";
  import { showFileLabel } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";

  import BookBackNav from "./BookBackNav.svelte";
  import type { ReaderWayBack } from "./reader-way-back.ts";
  import ReaderIcon from "./ReaderIcon.svelte";
  import { settingsKeyOf } from "./earlier-series.ts";
  import { TODAYS_PROBLEM_ACTIONS } from "./problem-actions.ts";
  import type { BookProblem } from "./opened-book.ts";
  import { readerSettings } from "./reader-settings.svelte.ts";

  interface Saying {
    readonly icon: Component<LucideProps>;
    readonly iconName: IconName;
    readonly title: () => string;
    readonly body: () => string;
  }

  const BUTTON_ICON_SIZE = 16;
  const TODAYS_FRAME = {
    column: "px-xl pbe-xl",
    stack: "",
    words: "gap-sm",
    body: "text-small",
    actions: "",
    media: undefined,
    iconSize: undefined,
    title: undefined,
  };
  const ANDROID_PHONE_FRAME = {
    column: "px-lg pbe-3xl",
    stack: "px-xl text-wrap max-inline-full",
    words: "gap-lg",
    body: `self-stretch ${ROW_SUBTITLE_TYPE}`,
    actions: "gap-lg",
    media: "bg-transparent text-muted block-auto inline-auto",
    iconSize: 48,
    title: "text-native-empty/native-empty font-normal tracking-native-empty",
  };
  const ANDROID_WIDE_FRAME = {
    ...ANDROID_PHONE_FRAME,
    column: TODAYS_FRAME.column,
    stack: "text-wrap max-inline-full",
  };
  const IPHONE_FRAME = {
    ...TODAYS_FRAME,
    column: "px-lg pbe-xl",
    stack: "gap-xl px-none text-wrap max-inline-full",
    body: `${EMPTY_BODY_TYPE} text-balance max-inline-page-problem-iphone`,
    media: "bg-transparent text-native-on-button-plain block-auto inline-auto",
    title: `${EMPTY_TITLE_TYPE} text-balance`,
  };
  const FRAMES = {
    android: ANDROID_PHONE_FRAME,
    ios: IPHONE_FRAME,
  };
  const SAYINGS = {
    missing: {
      icon: FolderSearch,
      iconName: "folder-search",
      title: m.reader_not_found,
      body: m.reader_not_found_body,
    },
    unreadable: {
      icon: FileX,
      iconName: "file-x",
      title: m.reader_unreadable,
      body: m.reader_unreadable_body,
    },
    failed: {
      icon: TriangleAlert,
      iconName: "triangle-alert",
      title: m.reader_failed_title,
      body: m.reader_failed,
    },
    notConnected: {
      icon: Unplug,
      iconName: "unplug",
      title: m.reader_not_connected,
      body: m.reader_not_connected_body,
    },
  } satisfies Record<BookProblem, Saying>;

  let {
    kind,
    place,
    platform,
    onShowFile,
    onFind,
    wayBack,
    onBack,
  }: {
    kind: BookProblem;
    place: BookPlace | null;
    platform: Platform;
    onShowFile: (() => void) | undefined;
    onFind?: (() => void) | undefined;
    wayBack: ReaderWayBack;
    onBack: () => Promise<void>;
  } = $props();

  const settings = untrack(() => readerSettings(settingsKeyOf(place)));
  const saying = $derived(SAYINGS[kind]);
  const libraryHref = resolve("/(app)");
  const showFile = $derived(showFileLabel(platform));
  const width = new WindowWidth();
  const drawnFor = $derived(emptyPageWidth(platform, width.current));
  const look = $derived(bookProblemLook(platform, drawnFor));
  const phone = $derived(phoneOf(platform, drawnFor));
  const wideFrame = $derived(
    platform === "android" ? ANDROID_WIDE_FRAME : TODAYS_FRAME,
  );
  const frame = $derived(phone === undefined ? wideFrame : FRAMES[phone]);
  const actions = $derived(
    problemActionGroup(platform, drawnFor, TODAYS_PROBLEM_ACTIONS),
  );
  const backLook = $derived(
    kind === "notConnected" && onFind !== undefined
      ? actions.other
      : actions.main,
  );
</script>

<main
  data-theme={settings.look.controls === "dark" ? "dark" : undefined}
  data-ground="grouped"
  class="flex flex-col bg-background text-foreground min-block-dvh touch:bg-native-grouped-ground"
>
  <BookBackNav {place} {platform} {wayBack} {onBack} />
  <div
    class={[
      "ms-safe-start me-safe-end flex flex-1 items-center justify-center",
      frame.column,
    ]}
  >
    <Empty
      class={[
        "gap-lg max-inline-book-problem expanded:max-inline-book-problem-wide",
        frame.stack,
      ]}
    >
      <div class={["flex flex-col items-center", frame.words]}>
        <EmptyMedia class={frame.media ?? look.media}>
          <ReaderIcon
            name={saying.iconName}
            fallback={saying.icon}
            isKit={look.hasKitIcons}
            size={frame.iconSize ?? look.iconSize}
            kitSize={frame.iconSize ?? look.iconSize}
          />
        </EmptyMedia>
        <h1 tabindex="-1" class={frame.title ?? look.bookTitle}>
          {saying.title()}
        </h1>
        <EmptyDescription class={frame.body}>
          {saying.body()}
        </EmptyDescription>
      </div>
      <div class={cn(actions.group, frame.actions)}>
        {#if kind === "notConnected" && onFind !== undefined}
          <button type="button" class={actions.main} onclick={onFind}>
            <ReaderIcon
              name="folder-search"
              fallback={FolderSearch}
              isKit={look.hasKitIcons}
              size={BUTTON_ICON_SIZE}
              kitSize={KIT_BUTTON_ICON_SIZE}
            />
            {m.missing_find_folder()}
          </button>
        {/if}
        <a
          href={wayBack.href}
          onclick={(event) => {
            event.preventDefault();
            void onBack();
          }}
          class={backLook}
        >
          <ReaderIcon
            name={wayBack.href === libraryHref ? "library" : "arrow-left"}
            fallback={wayBack.href === libraryHref ? Library : ArrowLeft}
            isKit={look.hasKitIcons}
            size={BUTTON_ICON_SIZE}
            kitSize={KIT_BUTTON_ICON_SIZE}
            class={wayBack.href === libraryHref ? "" : "rtl:-scale-x-100"}
          />
          {wayBack.genericLabel}
        </a>
        {#if kind === "unreadable" && onShowFile !== undefined}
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
    </Empty>
  </div>
</main>
