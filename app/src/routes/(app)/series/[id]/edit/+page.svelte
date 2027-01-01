<script lang="ts">
  import { X } from "@lucide/svelte";
  import { onDestroy, untrack } from "svelte";

  import { afterNavigate, beforeNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import ChangeCover from "#lib/change-cover/ChangeCover.svelte";
  import { coverSeriesOf } from "#lib/change-cover/cover-series.ts";
  import { focusWayIn } from "#lib/change-cover/return-focus.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { commands, type SeriesPerson } from "#lib/ipc/bindings.ts";
  import { coverUrl } from "#lib/library/cover-url.ts";
  import { realLook } from "#lib/library/series-look.ts";
  import { resolvedPathOf } from "#lib/navigation/app-path.ts";
  import { getBackGoesUp } from "#lib/navigation/back-goes-up.ts";
  import { guardLeaving } from "#lib/navigation/leave-guard.ts";
  import {
    navigateByItself,
    navigateTo,
    navigationStartedTo,
  } from "#lib/navigation/navigate-to.ts";
  import {
    leaveOverlaysThen,
    optionsToCarry,
  } from "#lib/navigation/overlay-back.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { watchScrolled } from "#lib/page/scrolled.ts";
  import {
    ANDROID_BAR_BUTTON,
    ANDROID_BAR_TITLE_INSET,
    TOP_BAR_FADE,
  } from "#lib/page/top-bar.ts";
  import {
    MAY_LAPSE,
    noticeFailure,
    noticeFailureOf,
  } from "#lib/notices/notice-failure.ts";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { getNotices, type UndoOffer } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { offersNameEditing } from "#lib/screenshot-mode/name-editing.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { AddingPerson } from "#lib/series/adding-person.svelte.ts";
  import { AddingTag } from "#lib/series/adding-tag.svelte.ts";
  import AddPersonDialog from "#lib/series/AddPersonDialog.svelte";
  import { askToEditDetails } from "#lib/series/asked-to-edit.ts";
  import {
    changesBetween,
    type DetailDraft,
    titleOnSave,
  } from "#lib/series/detail-edits.ts";
  import {
    type DetailsBeingEdited,
    detailsToEdit,
    saveDetails,
  } from "#lib/series/details-to-edit.ts";
  import DiscardDetailsDialog from "#lib/series/DiscardDetailsDialog.svelte";
  import EditDetailsFields from "#lib/series/EditDetailsFields.svelte";
  import { EditedCover } from "#lib/series/edited-cover.svelte.ts";
  import type { EditedSeries } from "#lib/series/edited-series.ts";
  import type { RemovedDetail } from "#lib/series/removed-detail.ts";
  import RemovedDetailStatus from "#lib/series/RemovedDetailStatus.svelte";
  import { seriesIdIn } from "#lib/series/series-id.ts";

  import type { PageProps } from "./$types";

  const CLOSE_ICON_SIZE = 24;
  const ANDROID_BAR = `box-content min-block-android-full-screen-bar ${TOP_BAR_FADE.colors}`;

  let { data }: PageProps = $props();

  const notices = getNotices();
  const screenshotMode = getScreenshotMode();
  const offersEditing = $derived(offersNameEditing(screenshotMode.isOn));
  const width = new WindowWidth();
  const isIosPhone = $derived(
    phoneOf(currentPlatform(), width.current) === "ios",
  );
  /** An iPad edits in a sheet over the series' own page. */
  const editsOverSeries = untrack(
    () => currentPlatform() === "ios" && !isIosPhone,
  );
  const isAndroid = currentPlatform() === "android";

  let series = $state<EditedSeries | undefined>();
  const fieldsId = $props.id();
  const adding = new AddingPerson();
  const addingTag = new AddingTag();
  let editing = $state<DetailsBeingEdited | undefined>();
  let removed = $state.raw<RemovedDetail | undefined>();
  const androidPhone = new AndroidPhoneEitherWay();
  const cover = new EditedCover(
    () => (offersEditing && androidPhone.isOn ? series?.changing : undefined),
    () => editing,
    { notices, offerUndo },
  );
  let leaveAfterDiscard = $state<(() => Promise<void>) | undefined>();
  let holdsBackHistory = $state(true);
  let scroller = $state<HTMLElement | null>(null);
  let isScrolled = $state(false);
  const backGoesUp = getBackGoesUp();
  let hasPageBehind = false;
  let hasForwardHistory = false;
  let isLeavingForGood = false;
  let restoringEditor:
    | {
        readonly url: string;
        readonly attempted: PopStateEvent;
        readonly leave: () => Promise<void>;
      }
    | undefined;

  const changed = $derived(
    editing === undefined ? [] : changesBetween(editing.opened, editing.draft),
  );

  $effect(() => guardLeaving(() => changed.length > 0));

  onDestroy(() => {
    cover.close();
  });

  function offerUndo(offer: UndoOffer): void {
    notices.offerUndo(offer);
    removed = undefined;
  }

  $effect(() => {
    if (!offersEditing) {
      untrack(() => {
        isLeavingForGood = true;
        void backToSeries();
      });
    }
  });

  $effect(() => {
    if (scroller === null || !isAndroid) {
      return;
    }
    return watchScrolled(scroller, (isNowScrolled) => {
      isScrolled = isNowScrolled;
    });
  });

  afterNavigate((navigation) => {
    hasPageBehind = navigation.from !== null;
    hasForwardHistory = navigation.type === "popstate" && navigation.delta < 0;
  });

  beforeNavigate((navigation) => {
    if (isLeavingForGood || changed.length === 0) {
      return;
    }
    navigation.cancel();
    if (navigation.type === "leave") {
      return;
    }
    if (navigation.type === "popstate" && navigation.from !== null) {
      const { delta, event, from } = navigation;
      if (leaveAfterDiscard !== undefined && delta < 0) {
        keepEditing();
        return;
      }
      hasForwardHistory ||= delta > 0;
      restoringEditor = {
        url: from.url.href,
        attempted: event,
        leave: () => stepInHistory(delta),
      };
      return;
    }
    const { to } = navigation;
    if (to !== null) {
      const target = resolvedPathOf(to.url);
      const options = optionsToCarry(navigation, navigationStartedTo(to.url));
      const leave = backGoesUp.isMoving
        ? () => backGoesUp.followLinkTo(target)
        : () => navigateTo(target, options);
      if (restoringEditor === undefined) {
        askToDiscard(leave);
      } else {
        restoringEditor = { ...restoringEditor, leave };
      }
    }
  });

  /** SvelteKit restores a canceled history traversal asynchronously, and the Android dialog must push its entry from the restored editor. */
  function askAfterRestoringEditor(event: PopStateEvent): void {
    if (
      restoringEditor !== undefined &&
      event !== restoringEditor.attempted &&
      location.href === restoringEditor.url
    ) {
      askToDiscard(restoringEditor.leave);
      restoringEditor = undefined;
    }
  }

  $effect(() => {
    const id = offersEditing ? seriesIdIn(data.id) : undefined;
    untrack(() => {
      if (id !== undefined && editsOverSeries) {
        askToEditDetails(data.id);
        void navigateByItself(resolve("/(app)/series/[id]", { id: data.id }), {
          replace: true,
        });
      } else if (id !== undefined) {
        void load(id);
      }
    });
  });

  async function load(id: EditedSeries["id"]): Promise<void> {
    const [overview, read] = await Promise.all([
      commands.seriesOverview(id),
      detailsToEdit(id),
    ]);
    if (!offersEditing) {
      return;
    }
    if (overview.status === "error") {
      failToOpen(overview.error);
      return;
    }
    if (read.kind === "failed") {
      failToOpen(read.error);
      return;
    }
    const look = realLook(overview.data);
    series = {
      id,
      ...look,
      changing: { ...coverSeriesOf(overview.data), cover: look.cover },
    };
    editing = read.editing;
  }

  function failToOpen(error: unknown): void {
    noticeFailureOf(notices, error, m.edit_details_open_failed(), MAY_LAPSE);
    void backToSeries();
  }

  function stepInHistory(delta: number): Promise<void> {
    history.go(delta);
    return Promise.resolve();
  }

  function backToSeries(): Promise<void> {
    if (hasPageBehind) {
      return stepInHistory(-1);
    }
    return backGoesUp.replaceWith(
      resolve("/(app)/series/[id]", { id: data.id }),
    );
  }

  function requestClose(): void {
    if (changed.length > 0) {
      askToDiscard(backToSeries);
      return;
    }
    void backToSeries();
  }

  /** A new history entry would erase the browser's existing Forward entries. */
  function askToDiscard(leave: () => Promise<void>): void {
    holdsBackHistory = !hasForwardHistory;
    leaveAfterDiscard = leave;
  }

  function keepEditing(): void {
    restoringEditor = undefined;
    leaveAfterDiscard = undefined;
  }

  function discard(): void {
    const leave = leaveAfterDiscard;
    keepEditing();
    if (leave !== undefined && editing !== undefined) {
      editing.draft = editing.opened;
      leaveOverlaysThen(leave);
    }
  }

  async function save(): Promise<void> {
    if (series === undefined || editing === undefined) {
      return;
    }
    const saved = await saveDetails(series.id, editing, notices);
    if (saved.kind === "pictureGone") {
      cover.pictureGone();
    }
    if (saved.kind === "pageGone") {
      cover.pageGone();
    }
    if (saved.kind === "failed" && saved.said !== undefined) {
      noticeFailure(notices, saved.said, MAY_LAPSE);
    }
    if (saved.kind !== "saved") {
      return;
    }
    isLeavingForGood = true;
    await backToSeries();
  }
</script>

<svelte:window onpopstate={askAfterRestoringEditor} />

{#if offersEditing && !editsOverSeries}
  <div
    data-report-capture-refuses="editing"
    data-ground={isIosPhone ? "grouped" : undefined}
    class={[
      "flex flex-1 flex-col min-block-none",
      isIosPhone ? "bg-native-grouped-ground" : "bg-background",
    ]}
  >
    <header
      class={[
        "flex shrink-0 items-center gap-xs ps-safe-start pe-safe-end pbs-safe-top",
        isAndroid && ANDROID_BAR,
        isAndroid && isScrolled && "bg-native-top-bar-scrolled",
      ]}
    >
      <div
        class={[
          "flex flex-1 items-center gap-xs",
          isAndroid
            ? "flex-wrap justify-end ps-sm pe-md"
            : "p-sm min-block-row",
          isIosPhone && "gap-sm px-lg py-md",
        ]}
      >
        <Button
          type="button"
          look={isIosPhone ? "header-control" : "icon"}
          iconOnly
          label={m.edit_details_close()}
          class={isIosPhone
            ? "ios:backdrop-blur-none"
            : isAndroid
              ? "relative block-native-button inline-native-button before:absolute before:block-touch-target before:inline-touch-target hover:bg-hover active:bg-pressed"
              : `relative block-touch-target inline-touch-target hover:bg-hover active:bg-pressed android:m-xs ${ANDROID_BAR_BUTTON}`}
          onclick={requestClose}
        >
          {#if isAndroid}
            <Icon name="x" />
          {:else}
            <X size={CLOSE_ICON_SIZE} aria-hidden="true" />
          {/if}
        </Button>
        <h1
          class={[
            "flex-1 text-bar-title",
            isAndroid && ANDROID_BAR_TITLE_INSET,
            isIosPhone &&
              "text-center text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title",
          ]}
          tabindex="-1"
        >
          {m.series_edit_details()}
        </h1>
        <Button
          type="button"
          look={isIosPhone ? "header-control" : "filled"}
          disabled={editing === undefined}
          isBusy={editing?.saving === true}
          class={isIosPhone
            ? "bg-native-button-primary px-md text-native-on-button-primary shadow-none ios:backdrop-blur-none"
            : isAndroid
              ? "relative rounded-full bg-transparent px-lg text-native-button/native-button font-native-button tracking-native-button text-native-on-button-plain shadow-none min-block-native-button before:absolute before:inset-x-none before:block-touch-target hover:bg-native-button-plain-hover active:bg-native-button-plain-pressed"
              : "rounded-full px-lg font-semibold min-block-touch-target"}
          onclick={() => {
            void save();
          }}
        >
          {m.edit_details_save()}
        </Button>
      </div>
    </header>
    <div
      bind:this={scroller}
      class="flex-1 overflow-y-auto ps-safe-start pe-safe-end pbe-safe-bottom"
    >
      <div class={["px-lg", isAndroid ? "pbs-lg pbe-lg" : "pbe-xl"]}>
        <div class={["flex flex-col", isAndroid ? "gap-lg" : "gap-md"]}>
          <p
            class={[
              "text-muted",
              isAndroid ? "text-native-row-subtitle" : "text-label",
            ]}
          >
            {m.edit_details_intro()}
          </p>
          {#if editing !== undefined}
            <EditDetailsFields
              id={fieldsId}
              details={editing.details}
              countsAgeRatings={editing.countsAgeRatings}
              draft={editing.draft}
              cover={cover.isOffered ? cover : undefined}
              {adding}
              {addingTag}
              isGrouped={isIosPhone}
              {isAndroid}
              onDraft={(draft: DetailDraft) => {
                if (editing !== undefined) {
                  editing.draft = draft;
                }
              }}
              {offerUndo}
              onRemoved={(name: string) => {
                removed = { name };
              }}
            />
          {/if}
          <RemovedDetailStatus
            {removed}
            onSaid={() => {
              removed = undefined;
            }}
          />
        </div>
        <NoticeRoom />
      </div>
    </div>
  </div>
  {#if editing !== undefined}
    <AddPersonDialog
      {adding}
      people={editing.draft.people}
      onPeople={(people: readonly SeriesPerson[]) => {
        if (editing !== undefined) {
          editing.draft = { ...editing.draft, people };
        }
      }}
    />
  {/if}
  <ChangeCover
    change={cover.change}
    onReturnFocus={() => {
      focusWayIn('[data-opens="change-cover"]');
    }}
  />
  {#if series !== undefined}
    <DiscardDetailsDialog
      isOpen={leaveAfterDiscard !== undefined}
      {holdsBackHistory}
      {series}
      title={editing === undefined
        ? series.title
        : titleOnSave(editing.details, editing.draft)}
      {changed}
      {coverUrl}
      onDiscard={discard}
      onKeepEditing={keepEditing}
    />
  {/if}
{/if}
