<script lang="ts">
  import { Slider } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { TouchSlide } from "#lib/components/ui/slider/touch-slide.ts";
  import type { TextDirection } from "#lib/navigation/back-swipe.ts";

  import type { ProgressSliderLook } from "./page-slider-look.ts";

  const INPUT =
    "absolute inset-none mx-none my-auto cursor-pointer opacity-0 inline-full";

  let {
    look,
    value,
    min,
    max,
    step,
    dir,
    label,
    labelledBy,
    valueText,
    inputClass,
    class: className,
    onChange,
    onCommit = () => undefined,
    isDragged = false,
    isAmongScrolledRows = false,
    onPointerDown,
    onFocusChange,
  }: {
    look: ProgressSliderLook;
    value: number;
    min: number;
    max: number;
    step: number;
    dir: TextDirection;
    valueText?: string | undefined;
    inputClass: string;
    class?: string | undefined;
    onChange: (value: number) => void;
    onCommit?: (() => void) | undefined;
    isDragged?: boolean | undefined;
    isAmongScrolledRows?: boolean | undefined;
    onPointerDown?: ((event: PointerEvent) => void) | undefined;
    onFocusChange?: ((isFocused: boolean) => void) | undefined;
  } & (
    | { label: string; labelledBy?: never }
    | { labelledBy: string; label?: never }
  ) = $props();

  const slide = new TouchSlide((asked) => {
    onChange(asked);
  });
  const progress = $derived(max > min ? (value - min) / (max - min) : 0);

  function ask(asked: number): void {
    slide.ask(asked);
  }

  function askByInput(
    event: Event & { currentTarget: HTMLInputElement },
  ): void {
    if (!slide.ask(Number(event.currentTarget.value))) {
      event.currentTarget.value = String(value);
    }
  }
</script>

<Slider.Root
  type="single"
  {min}
  {max}
  {step}
  bind:value={() => value, ask}
  {dir}
  thumbPositioning="exact"
  onValueCommit={onCommit}
  class={cn(look.root, className)}
  style={`--progress: ${String(progress)}`}
  data-direction={dir}
  data-dragging={isDragged ? "" : undefined}
  onpointerdown={onPointerDown}
  {@attach isAmongScrolledRows && slide.follow}
>
  <div class={look.track}>
    <div class={look.fill}></div>
  </div>
  <div data-progress-thumb class={look.thumb}></div>
  <Slider.Thumb index={0}>
    {#snippet child({ props }: { props: Record<string, unknown> })}
      <input
        {...props}
        style={undefined}
        type="range"
        {min}
        {max}
        {step}
        {value}
        aria-label={label}
        aria-labelledby={labelledBy}
        aria-valuetext={valueText}
        class={cn(INPUT, inputClass)}
        oninput={askByInput}
        onfocus={() => {
          onFocusChange?.(true);
        }}
        onblur={() => {
          onFocusChange?.(false);
        }}
      />
    {/snippet}
  </Slider.Thumb>
</Slider.Root>
