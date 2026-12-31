<script lang="ts">
  import {
    ArrowLeft,
    BookImage,
    ChevronLeft,
    CircleCheck,
    Library,
    Play,
  } from "@lucide/svelte";
  import { onMount, type Snippet, untrack } from "svelte";

  import { resolve } from "$app/paths";
  import type { ResolvedPathname } from "$app/types";
  import { cn } from "#lib/components/cn.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbPage,
    BreadcrumbSeparator,
  } from "#lib/components/ui/breadcrumb/index.ts";
  import {
    Card,
    CardContent,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
  } from "#lib/components/ui/card/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { readingTime } from "#lib/history/reading-time.ts";
  import {
    type BookReading,
    commands,
    type ReadingSummary,
    type SeriesNeighbour,
  } from "#lib/ipc/bindings.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import {
    type ActionGroupLook,
    actionGroupLook,
  } from "#lib/page/action-group.ts";
  import { type WidthClass, WindowWidth } from "#lib/page/breakpoints.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { drawForWidth } from "#lib/page/look-width.ts";
  import { currentPlatform, isPhone } from "#lib/page/platform.ts";
  import { GROUP_PLATE, WINDOWS_CARD_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { BookId } from "#lib/reader/opened-book.ts";
  import {
    READER_BUTTON,
    READER_ICON_SIZE,
    readerBackLook,
    readerButton,
  } from "#lib/reader/reader-bar.ts";
  import { onPlainClick } from "#lib/reader/reader-origin.ts";
  import ReaderBackArrow from "#lib/reader/ReaderBackArrow.svelte";
  import type { ReadingDirection } from "#lib/reader/reading-direction.svelte.ts";
  import { getSmartFeatures } from "#lib/reader/smart-features.svelte.ts";
  import {
    bookListWords,
    bookWords,
  } from "#lib/series-sections/book-number-words.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import { BookFinish, riseIn } from "./book-finish.svelte.ts";
  import FinishedTick from "./FinishedTick.svelte";
  import ReadingStats from "./ReadingStats.svelte";
  import UpNextLink from "./UpNextLink.svelte";
  import { stacksCutActions } from "./stacks-cut-actions.ts";
  import { getSkipUpNextSetting } from "./skip-up-next.svelte.ts";
  import { ANDROID_FILLED_CARD } from "./up-next-look.ts";

  const CHECK_SIZE = 20;
  const BUTTON_ICON_SIZE = 16;
  const ANDROID_BUTTON_ICON_SIZE = 20;
  const TODAYS_NAV =
    "flex items-center gap-xs self-start ps-reader-bar-start pe-reader-bar-end pbs-reader-bar-top min-inline-none expanded:ps-reader-side-start expanded:pe-reader-side-end expanded:pbs-md android:expanded:pbs-reader-bar-top-wide iphone-side:pe-none";
  const IPAD_NAV =
    "flex items-center self-start ps-reader-side-start pbs-reader-bar-top";
  const ANDROID_TOP_BAR =
    "box-content flex items-center self-start ps-reader-span-start pe-reader-span-end pbs-safe-top min-block-native-top-bar";
  const TODAYS_ROOM =
    "ps-reader-side-start pe-reader-side-end py-xl windows:px-xl iphone-side:min-inline-none iphone-side:ps-md iphone-side:pbs-md iphone-side:pbe-up-next-foot-on-its-side";
  const ANDROID_ROOM = "ps-page-start pe-page-end pbs-sm pbe-safe-bottom";
  const ANDROID_CARD = {
    card: cn("flex flex-col gap-lg py-series-card", ANDROID_FILLED_CARD),
    inset: "px-series-card",
  };
  const IOS_CARD = {
    card: "flex flex-col gap-lg py-lg",
    inset: "px-lg",
  };
  const TODAYS_CARD = {
    card: "flex flex-col gap-lg py-lg expanded:gap-xl expanded:py-xl",
    inset: "px-lg expanded:px-xl",
  };
  const NO_COVER_ICON_SIZE = 24;
  const READING_NAMES = {
    notStarted: m.reader_unread,
    started: m.reader_started,
    read: m.reader_read,
  } satisfies Record<BookReading["state"], () => string>;
  const READING_WORDS = {
    notStarted: m.reader_unread_word,
    started: m.reader_started_word,
    read: m.reader_read_word,
  } satisfies Record<BookReading["state"], () => string>;
  const PRIMARY =
    "flex items-center justify-center gap-sm rounded-shadcn-button bg-accent px-lg text-center text-body font-medium text-on-accent transition-control min-inline-none min-block-touch-target hover:bg-accent-hover active:bg-accent-pressed expanded:text-small expanded:min-block-pointer-button ios:rounded-ios-button ios:min-block-ios-control";
  const SECONDARY =
    "flex items-center justify-center gap-sm rounded-shadcn-button border border-border bg-card px-lg text-center text-body font-medium transition-control min-inline-none min-block-touch-target hover:bg-hover active:bg-pressed expanded:text-small expanded:min-block-pointer-button ios:rounded-ios-button ios:min-block-ios-control ios:border-transparent ios:bg-ios-fill";
  const CARD_ACTIONS = {
    group: "flex flex-col gap-sm px-lg expanded:flex-row expanded:px-xl",
    main: cn(PRIMARY, "inline-full expanded:flex-1"),
    other: cn(SECONDARY, "inline-full expanded:flex-1"),
  } satisfies ActionGroupLook;
  const WINDOWS_ACTION_FIT = "inline-full min-inline-none expanded:flex-1";
  const WINDOWS_CARD_ACTIONS = {
    group: CARD_ACTIONS.group,
    main: cn(
      variantClasses("primary", "regular", false, "windows"),
      WINDOWS_ACTION_FIT,
    ),
    other: cn(
      variantClasses("secondary", "regular", false, "windows"),
      WINDOWS_ACTION_FIT,
    ),
  } satisfies ActionGroupLook;
  const TODAYS_SWITCH_FOCUS =
    "focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent";
  const WINDOWS_SWITCH_FOCUS =
    "focus-visible:focus-ring focus-visible:ring-1 focus-visible:ring-native-focus-ring-inner";
  const PHONE_CARD_ACTION_GROUP =
    "flex flex-col px-lg ios:gap-md android:gap-lg";
  const STACK = "data-stacked:flex-col data-stacked:items-stretch";
  const ACROSS_THE_CARD = "inline-full text-center";

  let {
    book,
    title,
    seriesTitle,
    seriesHref,
    backHref,
    backLabel,
    onBack,
    goesBackToSeries = false,
    next,
    nextHref,
    direction,
    isShown,
    isMoving = false,
    isProgressLocked = false,
    returnToPage,
  }: {
    book: BookId;
    title: string;
    seriesTitle: string;
    seriesHref: ResolvedPathname;
    backHref: ResolvedPathname;
    backLabel: string;
    onBack: () => void;
    /** Whether going back lands on the series, so the links naming it go back too. */
    goesBackToSeries?: boolean;
    next: SeriesNeighbour | null;
    nextHref: ResolvedPathname | undefined;
    direction: ReadingDirection;
    isShown: boolean;
    /** Whether a page turn is still carrying the screen. */
    isMoving?: boolean;
    isProgressLocked?: boolean;
    returnToPage?: Snippet;
  } = $props();

  const goToSeries = $derived(
    goesBackToSeries ? onPlainClick(onBack) : undefined,
  );
  const skipUpNext = getSkipUpNextSetting();
  const platform = currentPlatform();
  const isWindows = platform === "windows";
  const windowWidth = new WindowWidth();
  /** The width the screen is drawn for, which on an iPad is a phone's. */
  const width = {
    get current(): WidthClass {
      return platform === "ios" ? "compact" : windowWidth.current;
    },
  };
  drawForWidth(width);
  const isOnPhone = $derived(isPhone(platform, width.current));
  const centresHead = $derived(isOnPhone && platform === "ios");
  const isOnIpad = $derived(centresHead && windowWidth.current !== "compact");
  const nav = $derived(isOnIpad ? IPAD_NAV : TODAYS_NAV);
  const isOnAndroidPhone = $derived(isOnPhone && platform === "android");
  const actions = $derived(
    acrossTheCard(
      isOnPhone
        ? actionGroupLook(platform, width.current, CARD_ACTIONS)
        : isWindows
          ? WINDOWS_CARD_ACTIONS
          : CARD_ACTIONS,
    ),
  );
  const actionLabel = $derived(
    isOnPhone ? "min-inline-none wrap-anywhere" : "truncate",
  );
  const stacksOnTablet = $derived(
    platform === "android" && !isOnPhone ? stacksCutActions : undefined,
  );
  const cardLook = $derived.by(() => {
    if (isOnAndroidPhone) {
      return ANDROID_CARD;
    }
    return centresHead ? IOS_CARD : TODAYS_CARD;
  });
  const smartFeatures = getSmartFeatures();
  const id = $props.id();
  const motion = new AndroidMotion("reader");
  const finish = new BookFinish(() => motion.allowed);
  let screen: HTMLElement | undefined = $state();
  let words: HTMLElement | undefined = $state();
  let heading: HTMLHeadingElement | undefined = $state();
  let summary = $state<ReadingSummary | null>(null);

  const nextKey = $derived(direction === "rightToLeft" ? "←" : "→");
  const stats = $derived(
    summary === null ||
      summary.secondsPerPage === null ||
      !smartFeatures.showsBookSummary
      ? undefined
      : { ...summary, secondsPerPage: summary.secondsPerPage },
  );
  const time = $derived(
    summary === null || stats !== undefined
      ? undefined
      : readingTime(summary.readSeconds),
  );

  export function focusHeading(): void {
    heading?.focus({ preventScroll: true });
  }

  function acrossTheCard(look: ActionGroupLook): ActionGroupLook {
    return isOnPhone
      ? {
          group: PHONE_CARD_ACTION_GROUP,
          main: cn(look.main, ACROSS_THE_CARD),
          other: cn(
            look.other,
            ACROSS_THE_CARD,
            platform === "android" && "text-muted",
          ),
        }
      : look;
  }

  const nextWords = $derived(next === null ? "" : bookWords(next));
  const nextTitle = $derived(next === null ? "" : bookListWords(next));
  const nextTitleId = `${id}-next-title`;

  function nextDetails(next: SeriesNeighbour): string {
    return next.pageCount === null
      ? READING_NAMES[next.reading.state]()
      : m.reader_next_details({
          count: next.pageCount,
          reading: READING_WORDS[next.reading.state](),
        });
  }

  function readSummary(): void {
    void commands.readingSummary(book).then((read) => {
      if (read.status === "ok") {
        summary = read.data;
      }
    });
  }

  onMount(() => {
    if (!untrack(() => isShown)) {
      readSummary();
    }
  });

  $effect(() => {
    if (isShown) {
      untrack(() => {
        focusHeading();
        readSummary();
        if (!isMoving && screen !== undefined && words !== undefined) {
          riseIn(screen, words, motion.allowed);
        }
      });
    }
  });

  $effect(() => {
    if (isShown && !isMoving && screen !== undefined) {
      const at = screen;
      untrack(() => {
        finish.mark(at);
      });
    }
  });

  $effect(() => () => {
    finish.stop();
  });
</script>

{#snippet buttonIcon(name: IconName, Fallback: typeof ArrowLeft)}
  {const look = $derived(
    cn("shrink-0", name === "arrow-left" && "rtl:-scale-x-100"),
  )}
  {#if isOnAndroidPhone}
    <Icon {name} size={ANDROID_BUTTON_ICON_SIZE} class={look} />
  {:else if centresHead && name === "play"}
    <Icon {name} size={BUTTON_ICON_SIZE} class={look} />
  {:else}
    <Fallback size={BUTTON_ICON_SIZE} aria-hidden="true" class={look} />
  {/if}
{/snippet}

<div
  bind:this={screen}
  data-up-next
  data-ground="grouped"
  class="pointer-events-none absolute inset-none flex touch-pan-y flex-col bg-background text-foreground touch:bg-native-grouped-ground iphone-side:flex-row"
>
  <nav
    aria-label={m.reader_breadcrumb()}
    class={["pointer-events-auto", isOnAndroidPhone ? ANDROID_TOP_BAR : nav]}
  >
    <a
      href={backHref}
      aria-label={backLabel}
      onclick={(event) => {
        event.preventDefault();
        onBack();
      }}
      class={isOnAndroidPhone
        ? cn(readerButton(platform, width.current), "mx-xs text-foreground")
        : centresHead
          ? readerBackLook(platform, width.current)
          : READER_BUTTON}
    >
      {#if isOnAndroidPhone || centresHead}
        <ReaderBackArrow {platform} isKit={isOnPhone} />
      {:else}
        <ChevronLeft
          size={READER_ICON_SIZE}
          aria-hidden="true"
          class="rtl:-scale-x-100"
        />
      {/if}
    </a>
    <Breadcrumb class={["hidden text-small", !centresHead && "expanded:block"]}>
      <BreadcrumbItem class="min-inline-none">
        <a
          href={seriesHref}
          onclick={goToSeries}
          class="block truncate text-muted transition-control max-inline-reader-crumb-series hover:text-foreground"
        >
          {seriesTitle}
        </a>
      </BreadcrumbItem>
      <BreadcrumbSeparator class="text-muted" />
      <BreadcrumbItem class="min-inline-none">
        <BreadcrumbPage class="block truncate max-inline-reader-crumb-book">
          {title}
        </BreadcrumbPage>
      </BreadcrumbItem>
    </Breadcrumb>
  </nav>
  <div
    class={[
      "flex flex-1 touch-pan-y flex-col overflow-y-auto",
      isOnAndroidPhone ? ANDROID_ROOM : TODAYS_ROOM,
    ]}
  >
    <div class={["flex flex-1 flex-col", isOnAndroidPhone && "pbe-2xl"]}>
      <section
        bind:this={words}
        aria-labelledby="{id}-heading"
        class={[
          "pointer-events-auto m-auto flex flex-col inline-full max-inline-up-next iphone-side:grid iphone-side:grid-cols-up-next-on-its-side iphone-side:max-inline-full",
          isOnAndroidPhone ? "gap-xl" : "gap-lg",
        ]}
      >
        <div
          class="contents iphone-side:col-start-1 iphone-side:row-start-1 iphone-side:flex iphone-side:flex-col iphone-side:gap-lg"
        >
          <div
            class={isOnPhone
              ? [
                  "flex flex-col gap-sm",
                  centresHead && "items-center text-center",
                ]
              : "flex items-start gap-md"}
          >
            {#if isProgressLocked}
              <Icon name="lock" />
            {:else if centresHead}
              <Icon
                name="circle-check"
                class="text-native-on-button-plain block-up-next-check inline-up-next-check"
              />
            {:else if isOnAndroidPhone}
              <FinishedTick {finish} />
            {:else if !isOnPhone}
              <span
                aria-hidden="true"
                class="flex shrink-0 items-center justify-center rounded-full bg-chip block-up-next-check inline-up-next-check"
              >
                <CircleCheck size={CHECK_SIZE} />
              </span>
            {/if}
            <div
              class={[
                "flex flex-col min-inline-none",
                isOnAndroidPhone ? "gap-xs" : "gap-2xs",
                isOnPhone && "self-stretch",
              ]}
            >
              <h2
                id="{id}-heading"
                bind:this={heading}
                tabindex="-1"
                class={isOnPhone
                  ? "text-native-end-title/native-end-title font-native-end-title tracking-native-end-title text-balance"
                  : "text-title font-semibold text-pretty"}
              >
                {isProgressLocked
                  ? m.reader_locked_end({ title })
                  : m.reader_finished({ title })}
              </h2>
              {#if isProgressLocked}
                <p class="text-small text-muted">
                  {m.reader_progress_locked()}
                </p>
              {:else}
                <p
                  class={[
                    isOnPhone ? ROW_SUBTITLE_TYPE : "text-small",
                    "text-muted",
                    !centresHead && "expanded:hidden",
                  ]}
                >
                  {time === undefined
                    ? m.reader_marked_read_in({ series: seriesTitle })
                    : m.reader_marked_read_in_after({
                        series: seriesTitle,
                        time,
                      })}
                </p>
                <p
                  class={[
                    "hidden text-small text-muted",
                    !centresHead && "expanded:block",
                  ]}
                >
                  {time === undefined
                    ? m.reader_marked_read()
                    : m.reader_marked_read_after({ time })}
                </p>
              {/if}
            </div>
          </div>
          {#if !isProgressLocked && stats !== undefined}
            <ReadingStats
              {title}
              {...stats}
              {isOnPhone}
              counted={finish.counted}
            />
          {/if}
        </div>
        <Card
          class={cn(
            cardLook.card,
            WINDOWS_CARD_PLATE,
            "iphone-side:col-start-2 iphone-side:row-span-2 iphone-side:row-start-1 iphone-side:self-start",
          )}
        >
          {#if next !== null && nextHref !== undefined}
            <CardHeader class={cardLook.inset}>
              <CardTitle
                class={isOnPhone
                  ? "text-native-notice-label/native-notice-label font-native-notice-label tracking-native-notice-label text-muted"
                  : "text-body expanded:text-title"}
              >
                {m.reader_up_next()}
              </CardTitle>
            </CardHeader>
            <CardContent
              class={[
                "flex items-center",
                isOnAndroidPhone ? "gap-lg" : "gap-md",
                cardLook.inset,
              ]}
            >
              <span
                data-up-next-cover
                class={[
                  "aspect-cover shrink-0 overflow-hidden bg-chip inline-up-next-cover expanded:inline-up-next-cover-wide",
                  isOnPhone
                    ? "flex items-center justify-center rounded-native-cover text-muted"
                    : "rounded-cover windows:rounded-windows-control",
                ]}
              >
                {#if next.cover !== null}
                  <img
                    src={coverUrl(next.cover)}
                    alt=""
                    class="object-cover block-full inline-full"
                  />
                {:else if isOnPhone}
                  <BookImage size={NO_COVER_ICON_SIZE} aria-hidden="true" />
                {/if}
              </span>
              <span
                class={[
                  "flex flex-col min-inline-none",
                  isOnAndroidPhone ? "gap-xs" : "gap-2xs",
                ]}
              >
                <span
                  id={nextTitleId}
                  class={[
                    "line-clamp-2",
                    isOnPhone
                      ? "text-native-end-book/native-end-book font-native-end-book tracking-native-end-book"
                      : "text-group-title font-semibold expanded:text-body",
                  ]}
                >
                  {nextTitle}
                </span>
                <span
                  class={[
                    isOnPhone ? ROW_SUBTITLE_TYPE : "text-small",
                    "text-muted",
                  ]}
                >
                  {nextDetails(next)}
                </span>
              </span>
            </CardContent>
            <CardFooter
              {@attach stacksOnTablet}
              class={cn(actions.group, cardLook.inset, stacksOnTablet && STACK)}
            >
              <UpNextLink
                href={nextHref}
                replaceState
                class={actions.main}
                describedBy={nextWords === nextTitle ? undefined : nextTitleId}
                hint={{
                  label: m.reader_read_next({ title: nextWords }),
                  keys: [nextKey],
                  shortcut:
                    direction === "rightToLeft" ? "ArrowLeft" : "ArrowRight",
                }}
              >
                {@render buttonIcon("play", Play)}
                <span data-action-label class={actionLabel}>
                  {m.reader_read_next({ title: nextWords })}
                </span>
                {#if !isWindows}
                  <Kbd
                    aria-hidden="true"
                    class="hidden border-transparent bg-on-accent text-accent shadow-none desktop:inline"
                  >
                    {nextKey}
                  </Kbd>
                {/if}
              </UpNextLink>
              <UpNextLink
                href={seriesHref}
                onclick={goToSeries}
                class={actions.other}
                hint={{
                  label: m.reader_back_to_the_series(),
                  keys: [m.reader_key_esc()],
                  shortcut: "Escape",
                }}
              >
                {@render buttonIcon("arrow-left", ArrowLeft)}
                <span data-action-label class={actionLabel}>
                  {m.reader_back_to_the_series()}
                </span>
                {#if !isWindows}
                  <Kbd
                    aria-hidden="true"
                    class="hidden border-transparent bg-transparent px-none font-medium text-muted shadow-none desktop:inline"
                  >
                    {m.reader_key_esc()}
                  </Kbd>
                {/if}
              </UpNextLink>
            </CardFooter>
          {:else}
            {#if !isProgressLocked}
              <CardHeader
                class={cn(cardLook.inset, isOnAndroidPhone && "gap-lg")}
              >
                <CardTitle
                  class={isOnPhone
                    ? "text-native-end-card-title/native-end-card-title font-native-end-card-title tracking-native-end-card-title wrap-anywhere"
                    : "text-body expanded:text-title"}
                >
                  {m.reader_series_finished()}
                </CardTitle>
                <CardDescription
                  class={isOnPhone ? ROW_SUBTITLE_TYPE : "text-small"}
                >
                  {m.reader_series_finished_body()}
                </CardDescription>
              </CardHeader>
            {/if}
            <CardFooter
              {@attach stacksOnTablet}
              class={cn(actions.group, cardLook.inset, stacksOnTablet && STACK)}
            >
              <a href={seriesHref} onclick={goToSeries} class={actions.main}>
                {@render buttonIcon("arrow-left", ArrowLeft)}
                <span data-action-label class={actionLabel}>
                  {m.reader_back_to_the_series()}
                </span>
              </a>
              <a href={resolve("/(app)")} class={actions.other}>
                {@render buttonIcon("library", Library)}
                <span data-action-label class={actionLabel}>
                  {m.reader_back_label()}
                </span>
              </a>
            </CardFooter>
          {/if}
        </Card>
        <div
          class="contents iphone-side:col-start-1 iphone-side:row-start-2 iphone-side:flex iphone-side:flex-col iphone-side:gap-lg"
        >
          {#if isShown}
            {@render returnToPage?.()}
          {/if}
          {#if next !== null && isOnAndroidPhone}
            <SettingSwitch
              label={m.reader_skip_this_screen()}
              description={m.reader_skip_this_screen_help()}
              isOn={skipUpNext.isOn}
              onToggle={() => {
                skipUpNext.turn(!skipUpNext.isOn);
              }}
              bleeds
              class="items-start py-md"
            />
          {:else if next !== null && isOnPhone}
            <div
              class={[
                "overflow-hidden rounded-card border border-border bg-card linux:border-0 linux:shadow-card-rest",
                GROUP_PLATE,
              ]}
            >
              <SettingSwitch
                label={m.reader_skip_this_screen()}
                description={m.reader_skip_this_screen_help()}
                isOn={skipUpNext.isOn}
                onToggle={() => {
                  skipUpNext.turn(!skipUpNext.isOn);
                }}
              />
            </div>
          {:else if next !== null}
            <Switch
              bind:checked={
                () => skipUpNext.isOn,
                (isOn: boolean) => {
                  skipUpNext.turn(isOn);
                }
              }
              aria-label={m.reader_skip_this_screen()}
              aria-describedby="{id}-skip-help"
              class={[
                "flex items-start gap-md text-start",
                isWindows ? WINDOWS_SWITCH_FOCUS : TODAYS_SWITCH_FOCUS,
              ]}
            >
              <span class="flex flex-1 flex-col gap-2xs">
                <span class="text-body font-medium expanded:text-small">
                  {m.reader_skip_this_screen()}
                </span>
                <span id="{id}-skip-help" class="text-small text-muted">
                  {m.reader_skip_this_screen_help()}
                </span>
              </span>
            </Switch>
          {/if}
          <p
            class={[
              "text-center text-muted",
              isOnAndroidPhone ? ROW_SUBTITLE_TYPE : "text-small",
            ]}
          >
            <span class="block desktop:hidden">
              {next === null
                ? m.reader_turn_again_to_series()
                : m.reader_turn_again({ title: nextWords })}
            </span>
            <span class="hidden desktop:block">
              {next === null
                ? m.reader_press_again_to_series({ key: nextKey })
                : m.reader_press_again({ key: nextKey, title: nextWords })}
            </span>
          </p>
        </div>
      </section>
    </div>
  </div>
</div>
