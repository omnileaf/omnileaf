<script lang="ts" generics="Shown extends ShownFolder">
  import { Folder, House } from "@lucide/svelte";
  import { type Snippet, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemContent,
    ItemDescription,
    ItemMedia,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { AndroidMotion, fadeIn } from "#lib/page/android-motion.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { folderTitle, type ShownFolder } from "./folder-title";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { ICON_SIZE } from "./icon-size";

  const FOLDER_RECONNECTED = "library-folder-reconnected";
  const SEPARATOR = " · ";
  const IOS_ICON_SIZE = 22;

  const LOOKS = {
    android: {
      title: "text-native-row-title/native-row-title font-regular",
      description: "text-native-row-subtitle",
      detail: "text-native-row-subtitle text-muted",
    },
    ios: {
      title: "truncate",
      description: "truncate",
      detail: "text-footnote text-muted",
    },
    standard: {
      title: "truncate text-body font-medium",
      description: "truncate text-detail",
      detail: "text-footnote text-muted",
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
  const drawsPhoneRow = $derived(
    android.isOn &&
      (isOwnCard || phoneOf(platform, width.current) === "android"),
  );
  const look = $derived(
    android.isOn ? LOOKS.android : isNative ? LOOKS.ios : LOOKS.standard,
  );

  const textScale = new TextScale();
  /** A path can hold a piece longer than any word, which breaks beside the actions until large text needs their room. */
  const breaksAnywhere = $derived(android.isOn && !textScale.isLarge);

  const glyphSize = $derived(isNative ? IOS_ICON_SIZE : ICON_SIZE);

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

  const wordsFollow = followsReconnection();
  const actionsFollow = followsReconnection();
</script>

<Item
  look={android.isOn ? "row" : isNative ? "row-static" : "folder"}
  class={[
    isOwnCard && "windows:py-md windows:pe-lg",
    android.isOn && "flex-wrap items-start gap-y-sm",
    drawsPhoneRow && "py-md",
  ]}
>
  {#if look === LOOKS.android}
    <span
      class="flex flex-1 items-start gap-native-row-gap self-stretch max-inline-full"
    >
      <Icon
        name={folder.kind === "home" ? "house" : "folder"}
        class={[
          "shrink-0",
          drawsPhoneRow &&
            (status === undefined ? "text-muted" : "text-danger"),
        ]}
      />
      {@render words()}
    </span>
  {:else}
    <ItemMedia
      class={isNative
        ? "text-accent"
        : [
            "rounded-control block-icon-tile inline-icon-tile",
            folder.kind === "home" ? "bg-accent-soft" : "bg-chip",
            isOwnCard && "windows:bg-transparent",
          ]}
    >
      {#if folder.kind === "home"}
        <House size={glyphSize} aria-hidden="true" />
      {:else}
        <Folder size={glyphSize} aria-hidden="true" />
      {/if}
    </ItemMedia>
    {@render words()}
  {/if}
  {#if android.isOn}
    <span
      {@attach actionsFollow}
      class={[
        "ms-auto flex items-center",
        drawsPhoneRow ? "gap-sm self-start" : "self-center",
      ]}
    >
      {@render action?.()}
    </span>
  {:else}
    {@render action?.()}
  {/if}
</Item>

{#snippet words()}
  <ItemContent>
    <ItemTitle class={look.title}>{folderTitle(folder)}</ItemTitle>
    <ItemDescription
      {@attach wordsFollow}
      class={[
        look.description,
        breaksAnywhere && "wrap-anywhere",
        status !== undefined && drawsPhoneRow && "android:text-danger",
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
        class={[
          look.detail,
          breaksAnywhere && "wrap-anywhere",
          drawsPhoneRow && "android:text-danger",
        ]}
      >
        {statusLine}
      </div>
    {/if}
    {#if detail !== undefined}
      <div class={[look.detail, breaksAnywhere && "wrap-anywhere"]}>
        {@render detail(folder)}
      </div>
    {/if}
  </ItemContent>
{/snippet}
