<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { HardDrive } from "@lucide/svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    ROW_SUBTITLE_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import type { LibraryFolder, Platform } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { phoneOf } from "#lib/page/platform.ts";
  import { CARD_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { libraryFolderShown } from "#lib/screenshot-mode/stand-ins.ts";
  import { FLUSH_BLEED } from "#lib/settings/android-flush-look.ts";

  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { watchLineCount } from "#lib/settings/line-count.ts";
  import { THREE_LINES } from "#lib/settings/setting-row-look.ts";

  import { folderLocation } from "./folder-location";
  import type { FolderList } from "./library-folders.svelte";

  let {
    folders,
    usesStandIns = false,
    platform,
    change,
    rowAction,
    class: className,
    children,
  }: {
    folders: FolderList;
    usesStandIns?: boolean;
    platform: Platform;
    change?: Snippet<[titleId: string, pathId: string]> | undefined;
    rowAction?: Snippet<[LibraryFolder]>;
    class?: ClassValue;
    children?: Snippet;
  } = $props();

  const ICON_SIZE = 18;
  const LINUX_ICON_SIZE = 16;
  const NATIVE_PLACE = `font-ui ${ROW_SUBTITLE_TYPE} wrap-anywhere text-muted`;
  const ANDROID_PLACE = `font-mono ${ROW_SUBTITLE_TYPE} wrap-anywhere text-muted`;
  const isLinux = $derived(platform === "linux");
  const headingId = $props.id();
  const pathId = `${headingId}-path`;
  const width = new WindowWidth();
  const isNative = $derived(phoneOf(platform, width.current) === "ios");
  const android = androidListLook();
  let lineCount = $state(0);

  function countLines(words: HTMLElement): () => void {
    return watchLineCount(words, (lines) => {
      lineCount = lines;
    });
  }
</script>

{#snippet place(home: LibraryFolder, look: string)}
  <code id={pathId} class={look}>
    {folderLocation(libraryFolderShown(home, usesStandIns), platform)}
  </code>
{/snippet}

<section data-settings-group aria-labelledby={headingId} class={className}>
  {#if folders.kind === "loaded" && folders.home !== undefined}
    {const home = $derived(folders.home)}
    <div
      class={[
        "flex flex-wrap items-center",
        android.isOn
          ? `${FLUSH_BLEED} py-md ps-native-row-start pe-native-row-end min-block-native-row-two`
          : [
              "gap-md rounded-card border border-border bg-card px-lg py-md linux:border-0 linux:px-xl linux:py-lg linux:shadow-card-rest",
              CARD_PLATE,
            ],
      ]}
    >
      <div
        class={[
          "relative flex flex-1 min-inline-none",
          android.isOn
            ? [
                "gap-native-row-gap",
                lineCount >= THREE_LINES ? "items-start" : "items-center",
              ]
            : "items-center gap-md",
          change !== undefined &&
            platform !== "android" &&
            "max-medium:basis-full",
        ]}
      >
        {#if android.isOn}
          <span
            class="flex shrink-0 items-center text-muted block-lh {ROW_TITLE_TYPE}"
          >
            <Icon name="hard-drive" />
          </span>
        {:else}
          <span
            aria-hidden="true"
            class="flex shrink-0 items-center justify-center rounded-tile border border-border bg-card block-entry-tile inline-entry-tile ios:rounded-settings-chip-ios ios:border-transparent ios:bg-ios-chip-grey ios:text-reader-white ios:block-settings-chip-ios ios:inline-settings-chip-ios android:rounded-full android:border-transparent android:bg-android-tonal android:block-settings-chip android:inline-settings-chip linux:bg-chip"
          >
            <HardDrive size={isLinux ? LINUX_ICON_SIZE : ICON_SIZE} />
          </span>
        {/if}
        <div
          {@attach android.isOn ? countLines : undefined}
          class={[
            "flex flex-1 flex-col min-inline-none",
            !android.isOn && "gap-2xs",
          ]}
        >
          <h2
            id={headingId}
            class={isNative || android.isOn
              ? ROW_TITLE_TYPE
              : "text-body font-medium desktop:font-semibold"}
          >
            {m.library_settings_home_folder()}
          </h2>
          {#if !isLinux}
            {@render place(
              home,
              android.isOn
                ? ANDROID_PLACE
                : isNative
                  ? NATIVE_PLACE
                  : "font-mono text-detail wrap-anywhere text-muted",
            )}
          {/if}
        </div>
        {#if platform === "android"}
          {@render change?.(headingId, pathId)}
        {/if}
      </div>
      <div class="ms-auto flex shrink-0 items-center gap-md">
        {#if platform !== "android"}
          {@render change?.(headingId, pathId)}
        {/if}
        {#if !android.isOn}
          {@render rowAction?.(home)}
        {/if}
      </div>
      {#if isLinux}
        {@render place(
          home,
          "basis-full rounded-field border border-border bg-chip px-md py-list-row-block font-mono text-detail wrap-anywhere",
        )}
        <div class="basis-full">{@render children?.()}</div>
      {/if}
    </div>
  {:else}
    <h2 id={headingId} class="px-xs text-caption font-semibold text-muted">
      {m.library_settings_home_folder()}
    </h2>
  {/if}
  {#if !(isLinux && folders.kind === "loaded" && folders.home !== undefined)}
    {@render children?.()}
  {/if}
</section>
