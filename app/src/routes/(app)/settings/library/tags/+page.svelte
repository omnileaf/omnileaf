<script lang="ts">
  import { Pencil, Search, Trash } from "@lucide/svelte";
  import { onMount } from "svelte";
  import { SvelteSet } from "svelte/reactivity";

  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
    ROW_SUBTITLE_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { TallCardShadow } from "#lib/components/ui/card/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { LINUX_FIELD } from "#lib/components/ui/input/linux-field.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { reportFailure } from "#lib/errors/report-failure.ts";
  import { touchResponse } from "#lib/haptics/touch-response.ts";
  import { commands, type LibraryTag } from "#lib/ipc/bindings.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { listenForLibraryChanges } from "#lib/library/library-changes.ts";
  import type { RenameFailure } from "#lib/library/rename-failure.ts";
  import RenameTagDialog from "#lib/library/RenameTagDialog.svelte";
  import { type ShownTag, shownTags } from "#lib/library/shown-tag.ts";
  import SwipeActions from "#lib/library/SwipeActions.svelte";
  import { GROUP_PLATE, IPAD_PLATE } from "#lib/page/plates.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { RowSwipe } from "#lib/series/row-swipe.svelte.ts";
  import {
    failureTitleOf,
    MAY_LAPSE,
    noticeFailure,
    noticeFailureOf,
  } from "#lib/notices/notice-failure.ts";
  import { offerLibraryUndo } from "#lib/notices/offer-library-undo.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { retryableUndo } from "#lib/notices/retryable-undo.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import { standInNumbers } from "#lib/screenshot-mode/stand-in-numbers.ts";
  import { tagStandIn } from "#lib/screenshot-mode/stand-ins.ts";
  import { offersNameEditing } from "#lib/screenshot-mode/name-editing.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  const ICON_SIZE = 16;
  const PHONE_ICON_SIZE = 24;
  const ANDROID_NOTE = `mbs-sm pbs-xs pbe-sm text-muted ${ROW_SUBTITLE_TYPE}`;
  const PHONE_ROW_BUTTON =
    "native-target rounded-full text-muted block-native-button inline-native-button hover:bg-hover active:bg-pressed";
  const ROW_BUTTON =
    "transition-control block-touch-target inline-touch-target hover:bg-hover active:bg-pressed ios:rounded-ios-button desktop:rounded-shadcn-control desktop:block-compact-button desktop:inline-compact-button";

  const android = androidListLook();
  const noteLook = $derived(
    android.isOn
      ? ANDROID_NOTE
      : "text-footnote text-muted linux:mbs-md linux:text-small ios:px-lg",
  );
  const ios = new IosPhone();
  const fieldLook = $derived.by(() => {
    if (android.isOn) {
      return "gap-lg rounded-full bg-android-container-high ps-lg pe-lg text-muted block-native-row";
    }
    return currentPlatform() === "ios"
      ? "gap-sm rounded-full border border-transparent bg-native-button-secondary px-md text-muted block-native-target focus-within:border-accent"
      : `gap-sm rounded-control border border-border bg-card px-md text-muted block-pointer-button focus-within:border-accent touch:block-touch-target ${LINUX_FIELD}`;
  });
  const textScale = new TextScale();
  const wrapsNames = $derived((android.isOn || ios.isOn) && textScale.isLarge);
  const swipe = new RowSwipe((side) => side === "towardStart");
  const notices = getNotices();
  const screenshotMode = getScreenshotMode();
  const locale = getLocale();
  let tags = $state<readonly LibraryTag[]>([]);
  let found = $state("");
  let renaming = $state<string | undefined>();
  let renameFailure = $state<RenameFailure | undefined>();
  let isRenaming = false;
  const removing = new SvelteSet<string>();
  $effect(() => {
    if (renaming === undefined) {
      renameFailure = undefined;
    }
  });
  const offersRenaming = $derived(offersNameEditing(screenshotMode.isOn));
  $effect(() => {
    if (!offersRenaming) {
      renaming = undefined;
    }
  });
  const listId = $props.id();

  const labelled = $derived(shownTags(tags, screenshotMode.isOn));
  const renamed = $derived(labelled.find(({ name }) => name === renaming));
  const shown = $derived(
    labelled.filter((tag) =>
      tag.label
        .toLocaleLowerCase(locale)
        .includes(found.trim().toLocaleLowerCase(locale)),
    ),
  );

  async function loadTags(): Promise<void> {
    const kept = await commands.libraryTags();
    if (kept.status === "error") {
      reportError(kept.error);
      return;
    }
    tags = kept.data;
  }

  async function rename(tag: string, to: string): Promise<void> {
    if (isRenaming) {
      return;
    }
    const respond = touchResponse();
    const shownTag = () => (screenshotMode.isOn ? tagStandIn(tag) : tag);
    isRenaming = true;
    renameFailure = undefined;
    try {
      const renamed = await commands.renameLibraryTagUndoable(tag, to);
      if (renamed.status === "error") {
        const said = failureTitleOf(
          renamed.error,
          await standInNumbers.composed(() =>
            m.manage_tags_rename_failed({ tag: shownTag() }),
          ),
        );
        if (said !== undefined && renaming === tag) {
          renameFailure = { name: to, message: said };
        } else if (said !== undefined) {
          noticeFailure(notices, said, MAY_LAPSE);
        }
        return;
      }
      renaming = undefined;
      if (renamed.data !== null) {
        respond("confirm");
        offerLibraryUndo(
          notices,
          await standInNumbers.composed(() =>
            m.manage_tags_renamed({ tag: shownTag() }),
          ),
          renamed.data,
          loadTags,
        );
      }
      await loadTags();
    } catch (error) {
      reportFailure(error);
    } finally {
      isRenaming = false;
    }
  }

  async function remove(tag: ShownTag): Promise<void> {
    if (removing.has(tag.name)) {
      return;
    }
    removing.add(tag.name);
    try {
      await removeOnce(tag);
    } finally {
      removing.delete(tag.name);
    }
  }

  async function removeOnce({ name: tag }: ShownTag): Promise<void> {
    const shownTag = () => (screenshotMode.isOn ? tagStandIn(tag) : tag);
    const removed = await commands.removeLibraryTag(tag);
    if (removed.status === "error") {
      noticeFailureOf(
        notices,
        removed.error,
        await standInNumbers.composed(() =>
          m.manage_tags_delete_failed({ tag: shownTag() }),
        ),
        MAY_LAPSE,
      );
      return;
    }
    tags = tags.filter((one) => one.name !== tag);
    const carrying = removed.data;
    if (carrying === null) {
      return;
    }
    notices.offerUndo({
      title: await standInNumbers.composed(() =>
        m.manage_tags_deleted({ tag: shownTag() }),
      ),
      undo: retryableUndo(
        notices,
        () =>
          commands.labelSeries(carrying, {
            categoriesAdded: [],
            categoriesRemoved: [],
            categoriesCreated: [],
            tagsAdded: [tag],
            tagsRemoved: [],
          }),
        loadTags,
      ),
    });
  }

  onMount(() => {
    void loadTags();
    return listenForLibraryChanges(() => {
      void loadTags();
    }, reportFailure);
  });
</script>

<GroupedGround>
  <SectionHeading
    title={m.manage_tags_title()}
    parent={{ route: "/(app)/settings/library", title: m.library_title() }}
  />
  <div
    class={[
      "mbs-pane-gap flex flex-col ios:max-medium:mbs-sm android:mbs-none",
      android.isOn ? "gap-none" : "gap-sm",
    ]}
  >
    <InputGroup class={fieldLook}>
      {#if android.isOn}
        <Icon
          name="search"
          size={PHONE_ICON_SIZE}
          class="shrink-0 text-foreground"
        />
      {:else}
        <Search size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
      {/if}
      <Input
        type="search"
        value={found}
        oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
          found = event.currentTarget.value;
        }}
        aria-label={m.manage_tags_find()}
        placeholder={m.manage_tags_find()}
        class="no-search-cancel text-small text-foreground touch:text-body"
      />
    </InputGroup>
    {#if tags.length === 0}
      <p class={noteLook}>
        {m.manage_tags_none()}
      </p>
    {:else}
      <p class={noteLook}>
        {m.manage_tags_intro({ count: tags.length })}
      </p>
      <TallCardShadow rows={shown.length}>
        {#snippet children(shadow: string)}
          <ul
            id={listId}
            aria-label={m.manage_tags_list()}
            class={android.isOn
              ? "-mx-page-start -me-page-end flex flex-col"
              : ios.isOn
                ? `flex flex-col divide-y divide-ios-separator overflow-hidden ${GROUP_PLATE}`
                : [
                    "flex flex-col divide-y divide-border rounded-card border border-border bg-card linux:border-0 linux:px-sm linux:py-xs",
                    shadow,
                    IPAD_PLATE,
                  ]}
          >
            {#each shown as tag (tag.name)}
              {#if ios.isOn}
                {const removeTag = $derived(() => {
                  void remove(tag);
                })}
                <li>
                  <SwipeActions
                    {swipe}
                    key={tag.name}
                    actions={[
                      ...(offersRenaming
                        ? [
                            {
                              name: "rename",
                              label: m.manage_tags_rename({ tag: tag.label }),
                              words: m.manage_tags_rename_action(),
                              isDestructive: false,
                              act: () => {
                                renaming = tag.name;
                              },
                            },
                          ]
                        : []),
                      {
                        name: "delete",
                        label: m.manage_tags_delete({ tag: tag.label }),
                        words: m.manage_tags_delete_action(),
                        isDestructive: true,
                        act: removeTag,
                      },
                    ]}
                    onFullSwipe={removeTag}
                  >
                    <span
                      class={[
                        "flex items-center gap-x-md ps-lg pe-lg min-block-native-row",
                        wrapsNames && "flex-wrap py-xs",
                      ]}
                    >
                      <span
                        class={[
                          "flex-1 text-native-row-title/native-row-title tracking-native-row-title",
                          wrapsNames
                            ? "wrap-break-word max-inline-full"
                            : "truncate",
                        ]}
                      >
                        {tag.label}
                      </span>
                      <span class={["shrink-0 text-muted", IOS_ROW_TITLE_TYPE]}>
                        {m.library_series_count({ count: tag.seriesCount })}
                      </span>
                    </span>
                  </SwipeActions>
                </li>
              {:else}
                <li
                  class={[
                    "flex items-center",
                    wrapsNames && "flex-wrap",
                    android.isOn
                      ? "gap-sm py-sm ps-lg pe-xl min-block-native-row-two"
                      : "gap-sm py-sm ps-list-row pe-sm linux:ps-sm linux:pe-xs linux:min-block-settings-row",
                  ]}
                >
                  <span
                    class={[
                      "flex flex-1 flex-col",
                      wrapsNames ? "max-inline-full" : "min-inline-none",
                      !android.isOn && "gap-2xs",
                    ]}
                  >
                    <span
                      class={[
                        !wrapsNames && "truncate",
                        android.isOn
                          ? ROW_TITLE_TYPE
                          : [
                              "font-medium linux:text-small",
                              IOS_ROW_TITLE_TYPE,
                            ],
                      ]}
                    >
                      {tag.label}
                    </span>
                    <span
                      class={[
                        "text-muted",
                        android.isOn
                          ? ROW_SUBTITLE_TYPE
                          : [
                              "text-detail linux:text-small",
                              IOS_ROW_SUBTITLE_TYPE,
                            ],
                      ]}
                    >
                      {m.library_series_count({ count: tag.seriesCount })}
                    </span>
                  </span>
                  <span class="ms-auto flex shrink-0 items-center gap-sm">
                    {#if offersRenaming}
                      <Tooltip label={m.manage_tags_rename({ tag: tag.label })}>
                        {#snippet child({ props })}
                          <Button
                            {...props}
                            look="icon"
                            class={android.isOn ? PHONE_ROW_BUTTON : ROW_BUTTON}
                            aria-label={m.manage_tags_rename({
                              tag: tag.label,
                            })}
                            onclick={() => {
                              renaming = tag.name;
                            }}
                          >
                            {#if android.isOn}
                              <Icon name="pencil" size={PHONE_ICON_SIZE} />
                            {:else}
                              <Pencil size={ICON_SIZE} aria-hidden="true" />
                            {/if}
                          </Button>
                        {/snippet}
                      </Tooltip>
                    {/if}
                    <Tooltip label={m.manage_tags_delete({ tag: tag.label })}>
                      {#snippet child({ props })}
                        <Button
                          {...props}
                          look="icon"
                          class={android.isOn ? PHONE_ROW_BUTTON : ROW_BUTTON}
                          aria-label={m.manage_tags_delete({ tag: tag.label })}
                          onclick={() => {
                            void remove(tag);
                          }}
                        >
                          {#if android.isOn}
                            <Icon name="trash" size={PHONE_ICON_SIZE} />
                          {:else}
                            <Trash size={ICON_SIZE} aria-hidden="true" />
                          {/if}
                        </Button>
                      {/snippet}
                    </Tooltip>
                  </span>
                </li>
              {/if}
            {/each}
          </ul>
        {/snippet}
      </TallCardShadow>
    {/if}
  </div>
  <RenameTagDialog
    usesStandIns={screenshotMode.isOn}
    tag={renamed}
    failure={renameFailure}
    onRename={(tag: string, to: string) => {
      void rename(tag, to);
    }}
    onClose={() => {
      renaming = undefined;
    }}
  />
</GroupedGround>
