<script lang="ts" generics="Shown extends ShownFolder">
  import { Folder, House } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemContent,
    ItemDescription,
    ItemMedia,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { folderTitle, type ShownFolder } from "./folder-title";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { ICON_SIZE } from "./icon-size";

  const SEPARATOR = " · ";
  const IOS_ICON_SIZE = 22;

  const LOOKS = {
    android: {
      title: "text-native-row-title/native-row-title font-regular",
      description: "text-native-row-subtitle wrap-anywhere",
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
  const look = $derived(
    android.isOn ? LOOKS.android : isNative ? LOOKS.ios : LOOKS.standard,
  );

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
</script>

<Item
  look={android.isOn ? "row" : isNative ? "row-static" : "folder"}
  class={[
    isOwnCard && "windows:py-md windows:pe-lg",
    android.isOn && "items-start android:max-medium:py-md",
  ]}
>
  {#if look === LOOKS.android}
    <Icon
      name={folder.kind === "home" ? "house" : "folder"}
      class={[
        "self-start",
        status === undefined
          ? "android:max-medium:text-muted"
          : "android:max-medium:text-danger",
      ]}
    />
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
  {/if}
  <ItemContent>
    <ItemTitle class={look.title}>{folderTitle(folder)}</ItemTitle>
    <ItemDescription
      class={[
        look.description,
        status !== undefined && "android:max-medium:text-danger",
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
      <div class={[look.detail, "android:max-medium:text-danger"]}>
        {statusLine}
      </div>
    {/if}
    {#if detail !== undefined}
      <div class={look.detail}>{@render detail(folder)}</div>
    {/if}
  </ItemContent>
  {#if android.isOn}
    <span
      class="flex items-center self-center android:max-medium:gap-sm android:max-medium:self-start"
    >
      {@render action?.()}
    </span>
  {:else}
    {@render action?.()}
  {/if}
</Item>
