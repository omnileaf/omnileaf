<script lang="ts">
  import { Slider } from "bits-ui";

  import { readsToastRooms } from "#lib/notices/toast-room.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { spreadPosition } from "./spreads.ts";
  import { stripScrubberLook } from "./strip-scrubber-look.ts";

  type KeyHandler = (event: KeyboardEvent) => void;

  const look = stripScrubberLook(currentPlatform());
  const RESOLUTION = 1000;
  const MAIN_BUTTON = 0;
  const VERTICAL_TOP_IS_START = "rtl";

  let {
    progress,
    shown,
    count,
    position,
    onScrub,
    onSeek,
    pageAlong,
    onSliderHeld,
    isBesidePanel = false,
  }: {
    progress: number;
    shown: number;
    count: number;
    position: string | undefined;
    onScrub: (along: number) => void;
    onSeek: (index: number) => void;
    pageAlong: (along: number) => number;
    onSliderHeld: (isHeld: boolean) => void;
    isBesidePanel?: boolean;
  } = $props();

  let holdingPointer = $state<number | undefined>();
  let aimed = $state<number | undefined>();
  const isHeld = $derived(holdingPointer !== undefined);
  const along = $derived(aimed ?? progress);
  const page = $derived(aimed === undefined ? shown : pageAlong(aimed));

  function hold(event: PointerEvent): void {
    if (holdingPointer !== undefined || event.button !== MAIN_BUTTON) {
      return;
    }
    holdingPointer = event.pointerId;
    onSliderHeld(true);
  }

  function scrubTo(value: number): void {
    if (isHeld) {
      aimed = value;
    } else {
      onScrub(value);
    }
  }

  function release(event: PointerEvent): boolean {
    if (event.pointerId !== holdingPointer) {
      return false;
    }
    holdingPointer = undefined;
    aimed = undefined;
    onSliderHeld(false);
    return true;
  }

  function letGo(event: PointerEvent): void {
    const target = aimed;
    if (release(event) && target !== undefined && pageAlong(target) !== shown) {
      onScrub(target);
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

  function step(key: string): number | undefined {
    if (key === "ArrowDown" || key === "ArrowRight" || key === "PageDown") {
      return shown + 1;
    }
    if (key === "ArrowUp" || key === "ArrowLeft" || key === "PageUp") {
      return shown - 1;
    }
    return undefined;
  }

  /** bits-ui writes its `dir` prop onto the slider's element, and here that prop only makes the track's top its start, so the element keeps the page's own direction. */
  function withPageDirection(
    props: Record<string, unknown>,
  ): Record<string, unknown> {
    return { ...props, dir: undefined };
  }

  function isKeyHandler(value: unknown): value is KeyHandler {
    return typeof value === "function";
  }

  /** Where Home and End go; bits-ui says nothing when the handle is there already, though the page read may be another. */
  function endOf(key: string): number | undefined {
    if (key === "Home") {
      return 0;
    }
    return key === "End" ? 1 : undefined;
  }

  function keyHandler(props: Record<string, unknown>): KeyHandler {
    const inherited = props.onkeydown;
    return (event) => {
      const end = endOf(event.key);
      if (end !== undefined) {
        event.preventDefault();
        onScrub(end);
        return;
      }
      const target = step(event.key);
      if (target === undefined) {
        if (isKeyHandler(inherited)) {
          inherited(event);
        }
        return;
      }
      event.preventDefault();
      if (target >= 0 && target < count) {
        onSeek(target);
      }
    };
  }
</script>

<svelte:window onpointerup={letGo} onpointercancel={cancel} />

<div
  data-scrubber
  class={[look.root, isBesidePanel ? look.besidePanel : look.atPageEnd]}
  {@attach readsToastRooms}
>
  <Slider.Root
    type="single"
    min={0}
    max={RESOLUTION}
    step={1}
    value={Math.round(along * RESOLUTION)}
    orientation="vertical"
    dir={VERTICAL_TOP_IS_START}
    thumbPositioning="exact"
    onValueChange={(value) => {
      scrubTo(value / RESOLUTION);
    }}
    onpointerdown={hold}
    class={look.track}
    style={`--progress: ${String(along)}`}
  >
    {#snippet child({ props: root }: { props: Record<string, unknown> })}
      <span {...withPageDirection(root)}>
        <span aria-hidden="true" data-scrubber-range class={look.range}></span>
        <span aria-hidden="true" data-scrubber-rest class={look.rest}></span>
        <Slider.Thumb index={0}>
          {#snippet child({ props }: { props: Record<string, unknown> })}
            <span
              {...props}
              style={undefined}
              data-scrubber-handle
              aria-label={m.reader_slider()}
              aria-valuemin={1}
              aria-valuemax={count}
              aria-valuenow={page + 1}
              aria-valuetext={m.reader_slider_value({
                page: page + 1,
                count,
              })}
              class={look.handle}
              onkeydown={keyHandler(props)}
            ></span>
          {/snippet}
        </Slider.Thumb>
        {#if position !== undefined || aimed !== undefined}
          <span aria-hidden="true" data-scrubber-count class={look.count}>
            {aimed === undefined ? position : spreadPosition([page], count)}
          </span>
        {/if}
      </span>
    {/snippet}
  </Slider.Root>
</div>
