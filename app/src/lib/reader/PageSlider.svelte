<script lang="ts">
  import type { Attachment } from "svelte/attachments";
  import { on } from "svelte/events";

  import { m } from "#lib/paraglide/messages.js";

  import { pageSliderLook } from "#lib/reader/page-slider-look.ts";
  import ProgressSlider from "#lib/reader/ProgressSlider.svelte";
  import { getReaderChrome } from "#lib/reader/reader-chrome.svelte.ts";
  import type { ReadingDirection } from "#lib/reader/reading-direction.svelte.ts";

  const MAIN_BUTTON = 0;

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

  let holdingPointer = $state<number | undefined>();
  let aimed = $state<number | undefined>();
  const isHeld = $derived(holdingPointer !== undefined);
  const page = $derived(aimed ?? shown + 1);

  function hold(event: PointerEvent): void {
    if (holdingPointer !== undefined || event.button !== MAIN_BUTTON) {
      return;
    }
    holdingPointer = event.pointerId;
    onDrag(true);
  }

  function aimAt(target: number | undefined): void {
    aimed = target;
    onAim(target === undefined ? undefined : target - 1);
  }

  function release(event: PointerEvent): boolean {
    if (event.pointerId !== holdingPointer) {
      return false;
    }
    holdingPointer = undefined;
    aimAt(undefined);
    onDrag(false);
    return true;
  }

  function letGo(event: PointerEvent): void {
    const target = aimed;
    if (release(event) && target !== undefined && target !== shown + 1) {
      onSeek(target - 1);
    }
  }

  /** bits-ui's slider has no pointercancel handler and stays active after one, so a pointerup on the document ends its drag. */
  function cancel(event: PointerEvent): void {
    if (release(event)) {
      document.dispatchEvent(
        new PointerEvent("pointerup", {
          pointerId: event.pointerId,
          pointerType: event.pointerType,
        }),
      );
    }
  }

  function seekTo(target: number): void {
    if (isHeld) {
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
    isDragged={isHeld}
    onPointerDown={hold}
    {onFocusChange}
  />
</div>
