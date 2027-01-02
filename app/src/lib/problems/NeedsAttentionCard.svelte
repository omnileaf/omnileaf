<script lang="ts">
  import { ChevronRight, TriangleAlert } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import {
    Item,
    ItemContent,
    ItemDescription,
    ItemMedia,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { AndroidPhoneEitherWay } from "#lib/page/android-phone-either-way.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { attentionLook } from "./attention-look.ts";

  const ICON_SIZE = 18;
  const ANDROID_PHONE_ICON_SIZE = 24;
  const CHEVRON_SIZE = 18;

  let {
    count,
    isBesideSections = false,
    onOpen,
  }: {
    count: number;
    /** In the narrow list of sections beside a settings page. */
    isBesideSections?: boolean;
    onOpen: () => void;
  } = $props();

  const look = attentionLook(currentPlatform());
  const phone = new AndroidPhoneEitherWay();
  const iosPhone = new IosPhone();
  const badgeLook = $derived.by(() => {
    if (phone.isOn) {
      return "android-count";
    }
    return iosPhone.isOn ? "row-count" : "count";
  });
  const numbers = $derived(new Intl.NumberFormat(getLocale()));
</script>

<div
  data-settings-end
  class={[
    "overflow-hidden rounded-list bg-warning-soft android:rounded-android-md",
    phone.isOn && "mbs-sm",
    iosPhone.isOn && "rounded-native-group",
    phone.isOn || iosPhone.isOn ? "text-on-warning" : "text-foreground",
  ]}
>
  <Item
    look="settings-section"
    class="inline-full ios:max-medium:min-block-native-row-two"
  >
    {#snippet child({ props })}
      <button type="button" aria-haspopup="dialog" onclick={onOpen} {...props}>
        {#if phone.isOn}
          <TriangleAlert size={ANDROID_PHONE_ICON_SIZE} class="shrink-0" />
        {:else}
          <ItemMedia
            class="rounded-tile bg-warning-strong text-reader-black block-tile inline-tile ios:rounded-settings-chip-ios ios:block-settings-chip-ios ios:inline-settings-chip-ios android:rounded-full android:block-settings-chip android:inline-settings-chip"
          >
            <TriangleAlert size={ICON_SIZE} />
          </ItemMedia>
        {/if}
        <ItemContent class="text-start">
          <ItemTitle
            class={[
              "text-body ios:font-regular desktop:text-callout desktop:font-medium",
              phone.isOn && "font-regular",
              isBesideSections && "ios:text-label",
            ]}
          >
            {m.attention_title()}
          </ItemTitle>
          <ItemDescription
            class={phone.isOn || iosPhone.isOn
              ? `text-on-warning ${ROW_SUBTITLE_TYPE}`
              : "text-footnote text-foreground"}
          >
            {m.attention_things_to_fix({ count })}
          </ItemDescription>
        </ItemContent>
        <Badge
          look={badgeLook}
          aria-hidden="true"
          class={["shrink-0", badgeLook === "count" && look.badge]}
        >
          {numbers.format(count)}
        </Badge>
        {#if !phone.isOn}
          <ChevronRight
            size={CHEVRON_SIZE}
            class="shrink-0 text-muted rtl:-scale-x-100"
          />
        {/if}
      </button>
    {/snippet}
  </Item>
</div>
