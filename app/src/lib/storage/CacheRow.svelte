<script lang="ts">
  import {
    IOS_ROW_TITLE_TYPE,
    IOS_ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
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
  const phone = new AndroidPhone();
</script>

<div
  role={android.isOn ? "listitem" : undefined}
  class={[
    "flex items-center",
    phone.isOn
      ? "flex-wrap gap-x-lg gap-y-sm py-sm ps-lg pe-xl min-block-native-row-two"
      : "gap-md px-lg py-md",
  ]}
>
  <div
    class={[
      "flex flex-1 flex-col",
      phone.isOn ? "max-inline-full" : "gap-2xs min-inline-none",
    ]}
  >
    <span
      class={[
        "text-body",
        android.isOn
          ? "font-regular tracking-native-row-title"
          : [
              "font-medium expanded:font-semibold desktop:text-callout",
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
          : ["text-detail", IOS_ROW_SUBTITLE_TYPE],
      ]}
    >
      {detail}
    </span>
  </div>
  <Button
    type="button"
    look="outline"
    aria-label={m.storage_clear_label({ name: title })}
    disabled={isClearing}
    class={[
      "shrink-0 rounded-full px-lg text-body font-medium disabled:opacity-60 desktop:rounded-shadcn-control desktop:px-md desktop:text-label desktop:min-block-pointer-button",
      android.isOn
        ? "border-0 bg-native-accent-soft text-native-button/native-button font-native-button tracking-native-button text-native-on-button-secondary min-block-native-button"
        : "min-block-touch-target",
      phone.isOn && "ms-auto",
    ]}
    onclick={onClear}
  >
    {m.storage_clear()}
  </Button>
</div>
