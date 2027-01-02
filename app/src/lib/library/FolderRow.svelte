<script lang="ts" generics="Shown extends ShownFolder">
  import {
    IOS_ROW_TITLE_TYPE,
    IOS_ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Folder, House } from "@lucide/svelte";
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemContent,
    ItemDescription,
    ItemMedia,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { AndroidMotion, fadeIn } from "#lib/page/android-motion.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPointer, phoneOf } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { watchLineCount } from "#lib/settings/line-count.ts";
  import {
    androidRowHeight,
    THREE_LINES,
  } from "#lib/settings/setting-row-look.ts";

  import { folderTitle, type ShownFolder } from "./folder-title";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { ICON_SIZE } from "./icon-size";

  const FOLDER_RECONNECTED = "library-folder-reconnected";
  const SEPARATOR = " · ";
  const IOS_ICON_SIZE = 22;
  const LINUX_ICON_SIZE = 16;
  const PLATE_DETAIL = `text-muted ${ROW_SUBTITLE_TYPE}`;

  const LOOKS = {
    android: {
      title: "text-native-row-title/native-row-title font-regular",
      description: "text-native-row-subtitle",
      detail: "text-native-row-subtitle text-muted",
    },
    ios: {
      title: "truncate",
      description: "truncate",
      detail: `text-footnote text-muted ${IOS_ROW_SUBTITLE_TYPE}`,
    },
    iosLarge: {
      title: "",
      description: "wrap-break-word",
      detail: `text-footnote text-muted ${IOS_ROW_SUBTITLE_TYPE}`,
    },
    standard: {
      title: `truncate text-body font-medium ${IOS_ROW_TITLE_TYPE}`,
      description: `truncate text-detail linux:text-small ${IOS_ROW_SUBTITLE_TYPE}`,
      detail: `text-footnote text-muted ${IOS_ROW_SUBTITLE_TYPE}`,
    },
  } as const;

  let {
    folder,
    isFoundEmpty = false,
    isOwnCard = false,
    unavailableLine,
    location,
    detail,
    action,
  }: {
    folder: Shown;
    isFoundEmpty?: boolean;
    isOwnCard?: boolean;
    unavailableLine?: string | undefined;
    location?: Snippet;
    detail?: Snippet<[Shown]> | undefined;
    action?: Snippet | undefined;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isNative = $derived(phoneOf(platform, width.current) === "ios");
  const android = androidListLook();
  const textScale = new TextScale();
  const wrapsWords = $derived(isNative && textScale.isLarge);
  /** A narrow desktop window leaves a name no room beside its row's buttons. */
  const isNarrowDesktop = $derived(
    isPointer(platform) && width.current === "compact" && action !== undefined,
  );
  const stacksActions = $derived(wrapsWords || isNarrowDesktop);
  const look = $derived.by(() => {
    if (android.isOn) {
      return LOOKS.android;
    }
    if (isNative) {
      return wrapsWords ? LOOKS.iosLarge : LOOKS.ios;
    }
    return LOOKS.standard;
  });
  /** A path can hold a piece longer than any word, which breaks beside the actions on a phone held upright until large text needs their room. */
  const breaksAnywhere = $derived(
    phoneOf(platform, width.current) === "android" && !textScale.isLarge,
  );

  const isOnPlate = $derived(isNative && isOwnCard);
  const wrapsNames = $derived(isOnPlate && textScale.isLarge);
  const detailLook = $derived.by(() => {
    if (isOnPlate) {
      return PLATE_DETAIL;
    }
    return isOwnCard ? `${look.detail} linux:text-small` : look.detail;
  });

  const glyphSize = $derived.by(() => {
    if (platform === "ios") {
      return IOS_ICON_SIZE;
    }
    return platform === "linux" ? LINUX_ICON_SIZE : ICON_SIZE;
  });

  const status = $derived.by((): string | undefined => {
    if (isFoundEmpty) {
      return m.library_folder_found_empty();
    }
    return folder.isAvailable ? undefined : m.library_folder_unavailable();
  });

  const statusLine = $derived(
    isFoundEmpty || folder.isAvailable ? undefined : unavailableLine,
  );
  const leadStatus = $derived(statusLine === undefined ? status : undefined);
  const motion = new AndroidMotion("loading");

  /** Fades in what a folder's row says and offers once the folder can be reached again, the row staying where it is. */
  function followsReconnection(): Attachment<HTMLElement> {
    let wasAvailable = untrack(() => folder.isAvailable);
    return (part) => {
      const isBack = folder.isAvailable && !wasAvailable;
      wasAvailable = folder.isAvailable;
      if (isBack) {
        fadeIn(
          part,
          FOLDER_RECONNECTED,
          untrack(() => motion.allowed),
        );
      }
    };
  }

  let lineCount = $state(0);
  const isTall = $derived(lineCount >= THREE_LINES);
  const androidRow = $derived(
    androidRowHeight({ description: folder.location, lineCount }),
  );

  function countLines(words: HTMLElement): () => void {
    return watchLineCount(words, (lines) => {
      lineCount = lines;
    });
  }

  const wordsFollow = followsReconnection();
  const actionsFollow = followsReconnection();
</script>

<Item
  look={android.isOn ? "row" : isNative ? "row-static" : "folder"}
  class={[
    stacksActions && "flex-wrap",
    isOwnCard
      ? "windows:py-md windows:pe-lg linux:gap-list-row-block linux:py-list-row-block linux:ps-home-card linux:pe-icon-gap"
      : !android.isOn && "linux:py-md linux:ps-xl linux:pe-lg",
    android.isOn && ["flex-wrap gap-y-sm", androidRow],
  ]}
>
  {#if isOnPlate}
    <ItemMedia class="text-accent">
      <Icon name="folder" />
    </ItemMedia>
    {@render words()}
  {:else if look === LOOKS.android}
    <span
      class={[
        "flex flex-1 gap-native-row-gap max-inline-full",
        isTall ? "items-start" : "items-center",
      ]}
    >
      <span
        class={[
          "flex shrink-0 items-center block-lh",
          look.title,
          status === undefined ? "text-muted" : "text-danger",
        ]}
      >
        <Icon name={folder.kind === "home" ? "house" : "folder"} />
      </span>
      {@render words()}
    </span>
  {:else if stacksActions}
    <span
      class={[
        "flex items-center gap-md max-inline-full",
        isNarrowDesktop ? "basis-full" : "flex-1",
      ]}
    >
      {@render media()}
      {@render words()}
    </span>
  {:else}
    {@render media()}
    {@render words()}
  {/if}
  {#if android.isOn}
    <span {@attach actionsFollow} class="ms-auto flex items-center gap-sm">
      {@render action?.()}
    </span>
  {:else if stacksActions && action !== undefined}
    <span class="ms-auto flex items-center linux:gap-md">
      {@render action()}
    </span>
  {:else}
    {@render action?.()}
  {/if}
</Item>

{#snippet media()}
  <ItemMedia
    class={isNative
      ? "text-accent"
      : platform === "ios"
        ? "text-accent block-icon-tile inline-icon-tile"
        : [
            "rounded-control block-icon-tile inline-icon-tile linux:rounded-tile linux:border linux:border-border",
            folder.kind === "home" ? "bg-accent-soft" : "bg-chip",
            isOwnCard
              ? "windows:bg-transparent"
              : "linux:block-entry-tile linux:inline-entry-tile",
          ]}
  >
    {#if folder.kind === "home"}
      <House size={glyphSize} aria-hidden="true" />
    {:else}
      <Folder size={glyphSize} aria-hidden="true" />
    {/if}
  </ItemMedia>
{/snippet}

{#snippet words()}
  <ItemContent
    {@attach android.isOn ? countLines : undefined}
    class={isOwnCard ? "linux:gap-2xs" : undefined}
  >
    <ItemTitle
      class={[look.title, wrapsNames && "wrap-anywhere whitespace-normal"]}
    >
      {folderTitle(folder)}
    </ItemTitle>
    <ItemDescription
      {@attach wordsFollow}
      class={[
        look.description,
        breaksAnywhere && "wrap-anywhere",
        wrapsNames && "wrap-anywhere whitespace-normal",
        status !== undefined && android.isOn && "android:text-danger",
      ]}
    >
      {#if leadStatus !== undefined}<span>{leadStatus}</span>{SEPARATOR}{/if}
      {#if location === undefined}
        {folder.location}
      {:else}
        {@render location()}
      {/if}
    </ItemDescription>
    {#if statusLine !== undefined}
      <div
        class={cn(
          detailLook,
          breaksAnywhere && "wrap-anywhere",
          isNative && "text-danger",
          android.isOn && "android:text-danger",
        )}
      >
        {statusLine}
      </div>
    {/if}
    {#if detail !== undefined}
      <div class={[detailLook, breaksAnywhere && "wrap-anywhere"]}>
        {@render detail(folder)}
      </div>
    {/if}
  </ItemContent>
{/snippet}
