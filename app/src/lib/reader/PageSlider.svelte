<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";

  import { m } from "#lib/paraglide/messages.js";

  import { pageSliderLook } from "#lib/reader/page-slider-look.ts";
  import ProgressSlider from "#lib/reader/ProgressSlider.svelte";
  import { getReaderChrome } from "#lib/reader/reader-chrome.svelte.ts";
  import type { ReadingDirection } from "#lib/reader/reading-direction.svelte.ts";

  const DIR_ATTRIBUTES = {
    leftToRight: "ltr",
    rightToLeft: "rtl",
  } as const satisfies Record<ReadingDirection, string>;

  let {
    shown,
    count,
    direction,
    onSeek,
    onAim = () => undefined,
    onDrag,
    onFocusChange,
  }: {
    shown: number;
    count: number;
    direction: ReadingDirection;
    onSeek: (index: number) => void;
    onAim?: ((index: number | undefined) => void) | undefined;
    onDrag: (isDragged: boolean) => void;
    onFocusChange: (isFocused: boolean) => void;
  } = $props();

  let isHeld = $state(false);
  let aimed = $state<number | undefined>();
  let firstAim: number | undefined;
  let hasMoved = false;
  const page = $derived(aimed ?? shown + 1);

  function hold(): void {
    isHeld = true;
    firstAim = undefined;
    hasMoved = false;
    onDrag(true);
  }

  function aimAt(target: number | undefined): void {
    aimed = target;
    onAim(target === undefined ? undefined : target - 1);
  }

  function release(opens: boolean): void {
    if (!isHeld) {
      return;
    }
    const target = aimed;
    const endsWhereItBegan = hasMoved && target === firstAim;
    isHeld = false;
    aimAt(undefined);
    onDrag(false);
    if (
      opens &&
      target !== undefined &&
      target !== shown + 1 &&
      !endsWhereItBegan
    ) {
      onSeek(target - 1);
    }
  }

  function letGo(): void {
    release(true);
  }

  function cancel(): void {
    release(false);
  }

  function seekTo(target: number): void {
    if (isHeld) {
      firstAim ??= target;
      hasMoved ||= target !== firstAim;
      aimAt(target);
    } else {
      onSeek(target - 1);
    }
  }

  function consumeTouchMove(event: TouchEvent): void {
    if (event.cancelable) {
      event.preventDefault();
    }
  }

  /** Chromium starts a fling from a fast swipe that the slider's touch-action blocks and then swallows the next tap anywhere on the page for about a second, so the slider consumes the moves of a touch that starts on it. */
  const consumesTouchMoves: Attachment<HTMLElement> = (slider) =>
    on(slider, "touchmove", consumeTouchMove, { passive: false });

  const chrome = getReaderChrome();
  const look = $derived(pageSliderLook(chrome.platform, chrome.width));
</script>

<svelte:window onpointerup={letGo} onpointercancel={cancel} />

<div
  dir={DIR_ATTRIBUTES[direction]}
  class="flex flex-1 min-inline-none"
  {@attach consumesTouchMoves}
>
  <ProgressSlider
    {look}
    value={page}
    min={1}
    max={count}
    step={1}
    dir={DIR_ATTRIBUTES[direction]}
    label={m.reader_slider()}
    valueText={m.reader_slider_value({ page, count })}
    inputClass="block-full android:block-touch-target desktop:expanded:block-pointer-minimum"
    onChange={seekTo}
    onCommit={letGo}
    isDragged={isHeld}
    onPointerDown={hold}
    {onFocusChange}
  />
</div>
