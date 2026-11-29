<script lang="ts">
  import {
    ArrowLeft,
    FileX,
    FolderOpen,
    FolderSearch,
    Library,
    TriangleAlert,
    type LucideProps,
    Unplug,
  } from "@lucide/svelte";
  import { type Component, untrack } from "svelte";

  import { resolve } from "$app/paths";
  import {
    Empty,
    EmptyDescription,
    EmptyMedia,
  } from "#lib/components/ui/empty/index.ts";
  import type { BookPlace, Platform } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { cn } from "#lib/components/cn.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import {
    KIT_BUTTON_ICON_SIZE,
    plainProblemLook,
    problemActionGroup,
  } from "#lib/page/problem-look.ts";
  import { showFileLabel } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";

  import BookBackNav from "./BookBackNav.svelte";
  import type { ReaderWayBack } from "./reader-way-back.ts";
  import ReaderIcon from "./ReaderIcon.svelte";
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

  const settings = untrack(() =>
    readerSettings(place !== null && place.isInLibrary ? place.series : ""),
  );
  const saying = $derived(SAYINGS[kind]);
  const libraryHref = resolve("/(app)");
  const showFile = $derived(showFileLabel(platform));
  const width = new WindowWidth();
  const look = $derived(plainProblemLook(platform, width.current));
  const actions = $derived(
    problemActionGroup(platform, width.current, TODAYS_PROBLEM_ACTIONS),
  );
  const group = $derived(cn(actions.group, look.actions));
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
    class="flex flex-1 items-center justify-center px-xl pbe-xl android:max-medium:pbs-sm android:max-medium:pbe-android-problem-foot"
  >
    <Empty
      class={[
        "gap-lg max-inline-book-problem expanded:max-inline-book-problem-wide",
        look.column,
      ]}
    >
      <div class={look.stack}>
        <EmptyMedia class={look.media}>
          <ReaderIcon
            name={saying.iconName}
            fallback={saying.icon}
            isKit={look.hasKitIcons}
            size={look.iconSize}
            kitSize={look.iconSize}
          />
        </EmptyMedia>
        <h1 tabindex="-1" class={look.title}>
          {saying.title()}
        </h1>
        <EmptyDescription class="text-small">{saying.body()}</EmptyDescription>
      </div>
      <div class={group}>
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
