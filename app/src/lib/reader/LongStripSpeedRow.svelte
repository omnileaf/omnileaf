<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import { Slider } from "#lib/components/ui/slider/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    CARD_SWITCH,
    LINUX_SETTING_NAME,
    ROW,
  } from "#lib/settings/setting-row-look.ts";

  import {
    type ReaderLook,
    SCREENS_PER_MINUTE,
  } from "./reader-settings.svelte.ts";

  let {
    settings,
  }: {
    settings: {
      readonly look: Pick<ReaderLook, "screensPerMinute">;
      change(key: "screensPerMinute", value: number): void;
    };
  } = $props();

  const nameId = $props.id();
</script>

<div data-setting-row class={cn(ROW, CARD_SWITCH, "flex-wrap")}>
  <span id={nameId} class={["flex-1", LINUX_SETTING_NAME]}>
    {m.reading_long_strip_speed({ count: settings.look.screensPerMinute })}
  </span>
  <span class="inline-setting-control">
    <Slider
      aria-labelledby={nameId}
      min={SCREENS_PER_MINUTE.slowest}
      max={SCREENS_PER_MINUTE.fastest}
      step={SCREENS_PER_MINUTE.step}
      bind:value={
        () => settings.look.screensPerMinute,
        (screens: number) => {
          settings.change("screensPerMinute", screens);
        }
      }
    />
  </span>
</div>
