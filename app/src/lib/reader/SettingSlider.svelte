<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import { Slider } from "#lib/components/ui/slider/index.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { getTextDirection } from "#lib/paraglide/runtime.js";

  import ProgressSlider from "./ProgressSlider.svelte";
  import { PHONE_SETTING_SLIDERS } from "./setting-slider-look.ts";

  let {
    labelledBy,
    value,
    min,
    max,
    step,
    class: className,
    onChange,
  }: {
    labelledBy: string;
    value: number;
    min: number;
    max: number;
    step: number;
    class?: string | undefined;
    onChange: (value: number) => void;
  } = $props();

  const platform = currentPlatform();
  const width = lookWidth();
  const phone = $derived(phoneOf(platform, width.current));
  const look = $derived(
    phone === undefined ? undefined : PHONE_SETTING_SLIDERS[phone],
  );
</script>

{#if look !== undefined}
  <ProgressSlider
    look={look.slider}
    {value}
    {min}
    {max}
    {step}
    dir={getTextDirection()}
    {labelledBy}
    inputClass={look.input}
    class={cn(look.root, className)}
    isAmongScrolledRows
    {onChange}
  />
{:else}
  <Slider
    aria-labelledby={labelledBy}
    class={className}
    {min}
    {max}
    {step}
    bind:value={() => value, onChange}
  />
{/if}
