<script lang="ts">
  import {
    IOS_ROW_TITLE_TYPE,
    IOS_ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { IOS_ROW, IOS_TWO_LINE_ROW } from "#lib/settings/ios-group-look.ts";
  import {
    LINUX_SETTING_LINE,
    LINUX_SETTING_NAME,
  } from "#lib/settings/setting-row-look.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    title,
    detail,
    isClearing,
    onClear,
  }: {
    title: string;
    detail: string;
    isClearing: boolean;
    onClear: () => void;
  } = $props();

  const android = androidListLook();
  const isIos = currentPlatform() === "ios";
</script>

<div
  role={android.isOn ? "listitem" : undefined}
  class={[
    "flex items-center",
    android.isOn
      ? "flex-wrap gap-x-lg gap-y-sm py-sm ps-lg pe-xl min-block-native-row-two"
      : ["gap-md px-lg py-md linux:px-xl", IOS_ROW, IOS_TWO_LINE_ROW],
  ]}
>
  <div
    class={[
      "flex flex-1 flex-col",
      android.isOn
        ? "max-inline-full"
        : "gap-2xs min-inline-none linux:gap-xs ios-grouped:gap-none",
    ]}
  >
    <span
      class={[
        "text-body",
        android.isOn
          ? "font-regular tracking-native-row-title"
          : [
              "font-medium expanded:font-semibold desktop:text-callout",
              LINUX_SETTING_NAME,
              IOS_ROW_TITLE_TYPE,
            ],
      ]}
    >
      {title}
    </span>
    <span
      class={[
        "text-muted",
        android.isOn
          ? "text-native-row-subtitle"
          : ["text-detail", LINUX_SETTING_LINE, IOS_ROW_SUBTITLE_TYPE],
      ]}
    >
      {detail}
    </span>
  </div>
  {#if isIos}
    <Button
      type="button"
      variant="secondary"
      aria-label={m.storage_clear_label({ name: title })}
      disabled={isClearing}
      class="native-target shrink-0"
      onclick={onClear}
    >
      {m.storage_clear()}
    </Button>
  {:else}
    <Button
      type="button"
      look="outline"
      aria-label={m.storage_clear_label({ name: title })}
      disabled={isClearing}
      class={[
        "shrink-0 rounded-full px-lg text-body font-medium disabled:opacity-60 desktop:rounded-shadcn-control desktop:px-md desktop:text-label desktop:min-block-pointer-button",
        android.isOn
          ? "ms-auto border-0 bg-native-accent-soft text-native-button/native-button font-native-button tracking-native-button text-native-on-button-secondary min-block-native-button"
          : "min-block-touch-target",
      ]}
      onclick={onClear}
    >
      {m.storage_clear()}
    </Button>
  {/if}
</div>
