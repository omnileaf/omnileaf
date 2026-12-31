<script lang="ts">
  import { Info } from "@lucide/svelte";

  import {
    type AnimationGroup,
    getAnimationsSetting,
  } from "#lib/appearance/animations.svelte.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { type DeviceWord, ThisDevice } from "#lib/page/this-device.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import {
    FLUSH_FOOTER,
    FLUSH_NOTE,
  } from "#lib/settings/android-flush-look.ts";
  import { IOS_NOTE, IOS_PLATE } from "#lib/settings/ios-group-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import type { PageProps } from "./$types";

  const NOTE_ICON_SIZE = 16;
  const PHONE_NOTE_ICON_SIZE = 24;

  const REDUCE_MOTION = {
    phone: m.animations_reduce_motion,
    tablet: m.animations_reduce_motion_tablet,
    computer: m.animations_reduce_motion_desktop,
  } satisfies Record<DeviceWord, () => string>;

  let { data }: PageProps = $props();

  const isIos = currentPlatform() === "ios";
  const android = androidListLook();
  const phone = new AndroidPhone();

  const animations = getAnimationsSetting();
  const onPointer = $derived(isPointer(data.appInfo.platform));
  const device = new ThisDevice();
  const reduceMotionNote = $derived(REDUCE_MOTION[device.word]());
  const groups = $derived<
    readonly {
      readonly group: AnimationGroup;
      readonly label: string;
      readonly description: string;
    }[]
  >([
    {
      group: "navigation",
      label: m.animations_navigation(),
      description: onPointer
        ? m.animations_navigation_help_desktop()
        : m.animations_navigation_help(),
    },
    {
      group: "sheets",
      label: m.animations_sheets(),
      description: m.animations_sheets_help(),
    },
    {
      group: "reader",
      label: m.animations_reader(),
      description: onPointer
        ? m.animations_reader_help_desktop()
        : phone.isOn
          ? m.animations_reader_help_android_phone()
          : m.animations_reader_help(),
    },
    {
      group: "loading",
      label: m.animations_loading(),
      description: m.animations_loading_help(),
    },
  ]);
</script>

<SettingsGround>
  <SectionHeading
    title={m.animations_title()}
    parent={{ route: "/(app)/settings/advanced", title: m.advanced_title() }}
  />
  <div
    class={[
      "mbs-pane-gap flex flex-col ios:max-medium:mbs-sm android:mbs-none",
      android.isOn ? "gap-none" : "gap-lg ios:gap-xl",
    ]}
  >
    <p
      class={android.isOn
        ? FLUSH_NOTE
        : isIos
          ? IOS_NOTE
          : "text-body text-muted desktop:text-label"}
    >
      {m.animations_intro()}
    </p>
    <div
      class={isIos
        ? IOS_PLATE
        : "flex flex-col divide-y divide-border overflow-hidden rounded-card border border-border bg-card android:divide-y-0 android:overflow-visible android:border-0 android:bg-transparent linux:border-0 linux:shadow-card-rest"}
    >
      {#each groups as { group, label, description } (group)}
        <SettingSwitch
          bleeds
          {label}
          {description}
          isOn={animations.isOn(group)}
          onToggle={() => {
            animations.turn(group, !animations.isOn(group));
          }}
        />
      {/each}
    </div>
    {#if android.isOn}
      <p class={["flex items-start gap-lg", FLUSH_FOOTER]}>
        <Icon name="info" size={PHONE_NOTE_ICON_SIZE} class="shrink-0" />
        <span class="min-inline-none">{reduceMotionNote}</span>
      </p>
      <p class={FLUSH_FOOTER}>{m.animations_page_turns()}</p>
    {:else}
      <p
        class="flex items-start gap-sm text-footnote text-muted ios-grouped:-mbs-lg ios-grouped:px-lg"
      >
        <span aria-hidden="true" class="flex shrink-0 items-center block-lh">
          <Info size={NOTE_ICON_SIZE} />
        </span>
        <span class="min-inline-none">
          {reduceMotionNote}
        </span>
      </p>
      <p class="text-footnote text-muted ios-grouped:-mbs-lg ios-grouped:px-lg">
        {m.animations_page_turns()}
      </p>
    {/if}
  </div>
</SettingsGround>
