<script lang="ts">
  import { Dialog } from "bits-ui";
  import { onDestroy, tick, untrack } from "svelte";
  import { on } from "svelte/events";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    alertLook,
    ANDROID_DIALOG_TITLE,
    ANDROID_SHEET_DIALOG,
    CONTENT_DIALOG_PAGE,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import {
    DialogContent,
    DialogTitle,
  } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { ITEM_LOOKS, ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { CoverPage, SeriesBook } from "#lib/ipc/bindings.ts";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import {
    isAndroidTablet,
    isAndroidTabletUpright,
    keepOwnForm,
    WindowWidth,
  } from "#lib/page/breakpoints.ts";
  import DialogPageBar from "#lib/page/DialogPageBar.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import { readerTapWindow } from "#lib/reader/double-tap-window.ts";
  import { bookListWords } from "#lib/series-sections/book-number-words.ts";
  import {
    DISABLED_ICON,
    DISABLED_ROW,
  } from "#lib/settings/setting-row-look.ts";

  import {
    coverPlacerLook,
    type CoverPagesPlace,
    type CoverWindow,
  } from "./change-cover-look.ts";
  import type { CoverChange, CoverStep } from "./cover-change.svelte.ts";
  import type { PageSide, PlacedCover } from "./cover-source.ts";
  import CoverBookList from "./CoverBookList.svelte";
  import CoverPageGrid from "./CoverPageGrid.svelte";
  import CoverPlacer from "./CoverPlacer.svelte";

  let {
    change,
    onReturnFocus,
  }: {
    change: CoverChange;
    /** Puts focus back where the way in is, once the last screen has closed. */
    onReturnFocus: () => void;
  } = $props();

  type PageStep = Exclude<CoverStep, { kind: "sheet" }>;

  type PagesStep = Extract<PageStep, { kind: "pages" }>;
  /** What fills the window: one step, or the books beside the pages of the one chosen. */
  type Screen =
    | PageStep
    | {
        readonly kind: "booksAndPages";
        readonly pages: PagesStep | undefined;
      };

  const ROW_ICON_SIZE = 20;
  const DIALOG_LOOK = alertLook("android");

  /** What a screen is drawn for, so that none is ever reused for another. */
  function keyOf(step: Screen): unknown {
    switch (step.kind) {
      case "books":
      case "booksAndPages":
        return step.kind;
      case "pages":
        return step.book;
      case "placing":
        return step.facing ?? step.source;
    }
  }

  keepOwnForm();
  const phone = new AndroidPhoneEitherWay();
  const width = new WindowWidth({ isOwn: true });
  const isTablet = $derived(isAndroidTablet() && !phone.isOn);
  const opensAsSheet = $derived(!isTablet || isAndroidTabletUpright());
  const isBesidePages = $derived(isTablet && width.current === "expanded");
  const coverWindow = $derived.by((): CoverWindow => {
    if (isTablet) {
      return "tablet";
    }
    return phone.isOnItsSide ? "phoneOnItsSide" : "phone";
  });
  const pages = $derived(
    change.steps.flatMap((step): PageStep[] =>
      step.kind === "sheet" ? [] : [step],
    ),
  );
  /** The screens last shown, drawn while the page they are on fades away. */
  let closing: typeof pages = $state.raw([]);
  const drawn = $derived(screensOf(pages.length > 0 ? pages : closing));
  const top = $derived(drawn.at(-1));
  let heading: HTMLHeadingElement | null = $state(null);

  $effect.pre(() => {
    if (pages.length > 0) {
      closing = pages;
    }
  });

  $effect.pre(() => {
    const place = isBesidePages ? "besidePages" : "alone";
    untrack(() => {
      change.layBooks(place);
    });
  });

  function screensOf(steps: readonly PageStep[]): readonly Screen[] {
    if (!isBesidePages) {
      return steps;
    }
    return steps.flatMap((step, index): Screen[] => {
      const next = steps[index + 1];
      if (step.kind === "books") {
        return [
          {
            kind: "booksAndPages",
            pages: next?.kind === "pages" ? next : undefined,
          },
        ];
      }
      const isBeside =
        step.kind === "pages" && steps[index - 1]?.kind === "books";
      return isBeside ? [] : [step];
    });
  }

  const TITLES = {
    books: m.cover_choose_book,
    booksAndPages: m.cover_choose_page,
    pages: m.cover_choose_page,
    placing: m.cover_place,
  } satisfies Record<Screen["kind"], () => string>;

  async function focusHeading(): Promise<void> {
    await tick();
    heading?.focus({ preventScroll: true });
  }

  /** Android's lock cover sends this as it comes down, under which nothing of a series may stay open. */
  const APP_LOCKED = "omnileaf-panel-export-revoked";

  $effect(() => {
    if (change.series === undefined) {
      untrack(() => {
        change.close();
      });
    }
  });

  onDestroy(() => {
    change.close();
  });

  $effect(() =>
    on(window, APP_LOCKED, () => {
      change.end();
    }),
  );

  let depth = 0;
  $effect(() => {
    if (pages.length !== depth && pages.length > 0) {
      void focusHeading();
    }
    depth = pages.length;
  });

  const taps = readerTapWindow();
  let depthTapped = 0;

  /** Stops the second of two quick taps from choosing on a screen that the first one opened. */
  function stopRepeatedTap(event: MouseEvent): void {
    const { timeStamp: at, clientX: x, clientY: y } = event;
    if (event.detail === 0) {
      return;
    }
    if (change.steps.length > depthTapped && taps.isSecondTap({ at, x, y })) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    depthTapped = change.steps.length;
    taps.lifted({ at, x, y }, at);
  }

  function returnFocus(event: Event): void {
    event.preventDefault();
    if (change.steps.length === 0) {
      onReturnFocus();
    }
  }
</script>

{#snippet way(icon: IconName, label: string, choose: () => void)}
  <Button
    type="button"
    look="row"
    class={[ITEM_LOOKS.row, ROW_FOCUS_RING]}
    onclick={choose}
  >
    <Icon name={icon} size={ROW_ICON_SIZE} class="text-muted" />
    <span data-slot="item-title">{label}</span>
  </Button>
{/snippet}

<Dialog.Root
  bind:open={
    () => change.shown?.kind === "sheet",
    (open) => {
      if (!open && change.shown?.kind === "sheet") {
        change.goBack();
      }
    }
  }
>
  {#if opensAsSheet}
    <DrawerContent
      keepsPhoneForm
      inert={change.shown?.kind !== "sheet"}
      onclickcapture={stopRepeatedTap}
      onDismiss={() => {
        change.goBack();
      }}
      onCloseAutoFocus={returnFocus}
    >
      <DialogTitle
        class="px-lg pbe-lg text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title"
      >
        {m.cover_change()}
      </DialogTitle>
      <div
        {@attach marksActionRow}
        class="mbe-safe-bottom flex flex-col overflow-y-auto pbe-sm"
      >
        {@render ways()}
      </div>
    </DrawerContent>
  {:else}
    <DialogContent
      class={ANDROID_SHEET_DIALOG}
      overlayClass={DIALOG_LOOK.scrim}
      inert={change.shown?.kind !== "sheet"}
      onclickcapture={stopRepeatedTap}
      onCloseAutoFocus={returnFocus}
    >
      <DialogTitle class={["px-lg pbe-lg", ANDROID_DIALOG_TITLE]}>
        {m.cover_change()}
      </DialogTitle>
      <div class="flex flex-col overflow-y-auto">
        {@render ways()}
      </div>
      <div
        {@attach marksActionRow}
        class="flex justify-end px-lg pbs-sm pbe-xl"
      >
        <Button
          type="button"
          variant="plain"
          class={DIALOG_LOOK.cancel}
          onclick={() => {
            change.goBack();
          }}
        >
          {m.library_cancel()}
        </Button>
      </div>
    </DialogContent>
  {/if}
</Dialog.Root>

{#snippet ways()}
  {#if change.series?.isOutOfReach === true}
    <Button
      type="button"
      look="row"
      aria-disabled="true"
      class={[
        ITEM_LOOKS.row,
        ROW_FOCUS_RING,
        "aria-disabled:cursor-default aria-disabled:hover:bg-transparent",
      ]}
    >
      <Icon
        name="book-open"
        size={ROW_ICON_SIZE}
        class={["text-muted", DISABLED_ICON]}
      />
      <span class={["flex flex-col", DISABLED_ROW]}>
        <span data-slot="item-title">{m.cover_choose_page()}</span>
        <span data-slot="item-description" class="text-muted">
          {m.library_not_connected()}
        </span>
      </span>
    </Button>
  {:else}
    {@render way("book-open", m.cover_choose_page(), () => {
      void change.chooseBook();
    })}
  {/if}
  {@render way("images", m.cover_choose_picture(), () => {
    void change.choosePicture();
  })}
  {#if change.series?.showsChosen === true}
    {@render way("undo-2", m.cover_use_original(), () => {
      void change.useOriginal();
    })}
  {/if}
{/snippet}

<Dialog.Root
  bind:open={
    () => pages.length > 0,
    (open) => {
      if (!open && pages.length > 0) {
        change.goBack();
      }
    }
  }
>
  <DialogContent
    data-report-capture-refuses="editing"
    inert={pages.length === 0}
    onclickcapture={stopRepeatedTap}
    class={CONTENT_DIALOG_PAGE}
    onOpenAutoFocus={(event: Event) => {
      event.preventDefault();
      void focusHeading();
    }}
    onCloseAutoFocus={returnFocus}
  >
    {#if top !== undefined}
      <DialogPageBar
        bind:heading
        title={TITLES[top.kind]()}
        subtitle={top.kind === "pages" ? bookListWords(top.book) : undefined}
        onBack={() => {
          change.goBack();
        }}
      />
    {/if}
    <div class="relative -ms-safe-start flex-1 min-block-none">
      {#each drawn as step (keyOf(step))}
        {const isShown = $derived(step === top)}
        <div
          data-cover-step={step.kind}
          inert={!isShown}
          class={[
            "absolute inset-none flex scroll-pbe-safe-bottom flex-col overflow-y-auto",
            !isShown && "invisible",
          ]}
        >
          {@render screen(step)}
        </div>
      {/each}
    </div>
  </DialogContent>
</Dialog.Root>

{#snippet bookList(current: SeriesBook["id"] | undefined)}
  {const { books } = $derived(change)}
  {#if books !== undefined}
    <CoverBookList
      list={books.list}
      away={change.away}
      hasManySections={change.series?.hasManySections === true}
      {current}
      onChoose={(book: SeriesBook) => {
        void change.choosePage(book);
      }}
      onNearEnd={() => {
        void books.loadMore();
      }}
      onTryAgain={() => {
        void books.start();
      }}
    />
  {/if}
{/snippet}

{#snippet pageGrid(step: PagesStep, place: CoverPagesPlace)}
  <CoverPageGrid
    pages={step.listed?.pages}
    count={step.book.pageCount}
    {place}
    onChoose={(path: CoverPage["path"]) => {
      change.placePage(path);
    }}
  />
{/snippet}

{#snippet screen(step: Screen)}
  {#if step.kind === "books"}
    <div class="ps-safe-start pbe-safe-bottom">
      {@render bookList(undefined)}
    </div>
  {:else if step.kind === "pages"}
    <div class="ps-safe-start pbe-safe-bottom">
      {@render pageGrid(step, coverWindow)}
    </div>
  {:else if step.kind === "booksAndPages"}
    <div class="flex flex-1 ps-safe-start min-block-none">
      <div
        class="flex-none overflow-y-auto ps-md pbe-safe-bottom inline-cover-books"
      >
        {@render bookList(step.pages?.book.id)}
      </div>
      {#key step.pages?.book.id}
        <div class="flex-1 overflow-y-auto pbe-safe-bottom min-inline-none">
          {#if step.pages !== undefined}
            {@render pageGrid(step.pages, "besideBooks")}
          {/if}
        </div>
      {/key}
    </div>
  {:else}
    <CoverPlacer
      source={step.source}
      facing={step.facing}
      look={coverPlacerLook(coverWindow)}
      isSetting={change.isSetting}
      problem={change.problem}
      onSet={(cover: PlacedCover) => {
        void change.set(cover);
      }}
      onSide={(side: PageSide) => {
        change.placeSide(side);
      }}
      onCancel={() => {
        change.end();
      }}
      onUnavailable={() => {
        change.sourceUnavailable();
      }}
    />
  {/if}
{/snippet}
