<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";

  import SettingSlider from "./SettingSlider.svelte";
  import type { ReaderLight } from "./reader-settings.svelte.ts";
  import { type SliderLayout, sliderLayoutLook } from "./slider-layout.ts";

  let {
    light,
    layout = "panel",
    showsWarmth = true,
    onChange,
  }: {
    light: ReaderLight;
    layout?: SliderLayout;
    showsWarmth?: boolean;
    onChange: (light: ReaderLight) => void;
  } = $props();

  const LIGHT = { min: 0, max: 100, step: 1 } as const;

  const id = $props.id();
  const look = $derived(sliderLayoutLook(layout));
  const names = $derived(
    showsWarmth
      ? `${m.reader_brightness()}\n${m.reader_warmth()}`
      : m.reader_brightness(),
  );

  function setBrightness(brightness: number): void {
    onChange({ ...light, isOn: true, brightness });
  }

  function setWarmth(warmth: number): void {
    onChange({ ...light, isOn: true, warmth });
  }
</script>

<div class={look.list}>
  <div class={look.row}>
    <p data-label={names} class={look.label}>
      <span id="{id}-brightness" class="block">{m.reader_brightness()}</span>
    </p>
    <SettingSlider
      {...LIGHT}
      labelledBy="{id}-brightness"
      value={light.brightness}
      class={look.control}
      onChange={setBrightness}
    />
  </div>
  {#if showsWarmth}
    <div class={look.row}>
      <p data-label={names} class={look.label}>
        <span id="{id}-warmth" class="block">{m.reader_warmth()}</span>
      </p>
      <SettingSlider
        {...LIGHT}
        labelledBy="{id}-warmth"
        value={light.warmth}
        class={look.control}
        onChange={setWarmth}
      />
    </div>
  {/if}
</div>
