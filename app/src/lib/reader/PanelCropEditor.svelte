<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { omniUrl } from "#lib/omni/omni-url.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { Size } from "./page-fit.ts";
  import type { PanelExportLook } from "./panel-export-look.ts";
  import { isSideways, turnedPageSize } from "./page-rotation.ts";
  import {
    type Corner,
    CORNERS,
    cornerPoint,
    type CropPage,
    firstSelection,
    isEmpty,
    moveCorner,
    nearestCorner,
    pagePoint,
    type Point,
    type Selection,
    selectionBetween,
  } from "./panel-selection.ts";

  let {
    page,
    size = $bindable(),
    selection = $bindable(),
    look,
    onUnavailable,
  }: {
    page: CropPage;
    size: Size | undefined;
    selection: Selection | undefined;
    look: PanelExportLook;
    onUnavailable: () => void;
  } = $props();

  const KEY_STEPS: Readonly<Record<string, Point>> = {
    ArrowLeft: { x: -1, y: 0 },
    ArrowRight: { x: 1, y: 0 },
    ArrowUp: { x: 0, y: -1 },
    ArrowDown: { x: 0, y: 1 },
  };
  const FAST_KEY_STEP = 10;
  /** How far a finger may slip on the page and still count as a tap. */
  const TAP_SLOP = 8;

  interface Drag {
    readonly id: number;
    readonly pressed: Point;
    readonly start: Point;
    readonly original: Selection;
    /** The corner held and how far from it the pointer took hold, or undefined while a new selection is drawn. */
    readonly held: { readonly corner: Corner; readonly by: Point } | undefined;
    hasMoved: boolean;
  }

  const labels = $derived({
    topLeft: m.reader_crop_top_left(),
    topRight: m.reader_crop_top_right(),
    bottomLeft: m.reader_crop_bottom_left(),
    bottomRight: m.reader_crop_bottom_right(),
  });
  let surface: HTMLDivElement | undefined = $state();
  let artwork: HTMLImageElement | undefined = $state();
  let drag: Drag | undefined;

  function loaded(): void {
    const width = artwork?.naturalWidth ?? 0;
    const height = artwork?.naturalHeight ?? 0;
    if (width === 0 || height === 0) {
      onUnavailable();
      return;
    }
    size = turnedPageSize({ width, height }, page.rotation);
    selection ??= firstSelection(size, page.shown);
  }

  function pointAt(event: PointerEvent): Point | undefined {
    return surface === undefined || size === undefined
      ? undefined
      : pagePoint(surface.getBoundingClientRect(), size, {
          x: event.clientX,
          y: event.clientY,
        });
  }

  function start(event: PointerEvent, corner?: Corner): void {
    const at = pointAt(event);
    if (
      event.button !== 0 ||
      drag !== undefined ||
      selection === undefined ||
      at === undefined
    ) {
      return;
    }
    event.stopPropagation();
    surface?.setPointerCapture(event.pointerId);
    const from = corner && cornerPoint(selection, corner);
    drag = {
      id: event.pointerId,
      pressed: { x: event.clientX, y: event.clientY },
      start: at,
      original: selection,
      held: corner &&
        from && { corner, by: { x: from.x - at.x, y: from.y - at.y } },
      hasMoved: false,
    };
  }

  function move(event: PointerEvent): void {
    const at = pointAt(event);
    if (
      drag?.id !== event.pointerId ||
      at === undefined ||
      size === undefined
    ) {
      return;
    }
    const { pressed, start, original, held } = drag;
    drag.hasMoved ||=
      Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) >
      TAP_SLOP;
    if (held === undefined && !drag.hasMoved) {
      return;
    }
    const changed =
      held === undefined
        ? selectionBetween(start, at)
        : moveCorner(
            original,
            {
              corner: held.corner,
              to: { x: at.x + held.by.x, y: at.y + held.by.y },
            },
            size,
          );
    selection = isEmpty(changed) ? original : changed;
  }

  /** A tap on the page brings the nearest corner to it, so a corner can be placed without dragging. */
  function placeCorner({ start, original }: Drag, page: Size): void {
    selection = moveCorner(
      original,
      { corner: nearestCorner(original, start), to: start },
      page,
    );
  }

  function finish(event: PointerEvent): void {
    move(event);
    if (drag?.id !== event.pointerId) {
      return;
    }
    if (drag.held === undefined && !drag.hasMoved && size !== undefined) {
      placeCorner(drag, size);
    }
    drag = undefined;
  }

  function abandon(event: PointerEvent): void {
    if (drag?.id === event.pointerId) {
      selection = drag.original;
      drag = undefined;
    }
  }

  function nudge(event: KeyboardEvent, corner: Corner): void {
    const step = KEY_STEPS[event.key];
    if (step === undefined || selection === undefined || size === undefined) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const by = event.shiftKey ? FAST_KEY_STEP : 1;
    const from = cornerPoint(selection, corner);
    selection = moveCorner(
      selection,
      { corner, to: { x: from.x + step.x * by, y: from.y + step.y * by } },
      size,
    );
  }

  const share = (part: number, whole: number): string =>
    `${String((100 * part) / whole)}%`;
</script>

<div
  bind:this={surface}
  data-panel-crop-surface
  role="presentation"
  class={[
    "relative touch-none select-none max-inline-full",
    size === undefined && "invisible",
  ]}
  style:width={size === undefined
    ? undefined
    : `min(calc(100% - var(--spacing-touch-target)), calc((${look.pictureRoom} - var(--spacing-touch-target)) * ${String(size.width / size.height)}))`}
  style:aspect-ratio={size === undefined
    ? undefined
    : `${String(size.width)} / ${String(size.height)}`}
  onpointerdown={(event) => {
    start(event);
  }}
  onpointermove={move}
  onpointerup={finish}
  onpointercancel={abandon}
  onlostpointercapture={abandon}
>
  <div
    class="absolute inset-none overflow-hidden"
    style:container-type={page.rotation === 0 ? undefined : "size"}
  >
    <img
      bind:this={artwork}
      src={omniUrl(page.path)}
      alt={m.reader_page({ page: page.index + 1 })}
      class="pointer-events-none block-full inline-full"
      draggable="false"
      data-page-rotation={page.rotation === 0 ? undefined : ""}
      data-sideways={isSideways(page.rotation) ? "" : undefined}
      style:rotate={page.rotation === 0
        ? undefined
        : `${String(page.rotation)}deg`}
      onload={loaded}
      onerror={onUnavailable}
    />
    {#if size !== undefined && selection !== undefined}
      <div
        data-panel-crop-selection
        class={["pointer-events-none absolute outline-2", look.outline]}
        style:box-shadow="0 0 0 100vmax var(--color-scrim)"
        style:left={share(selection.left, size.width)}
        style:top={share(selection.top, size.height)}
        style:width={share(selection.right - selection.left, size.width)}
        style:height={share(selection.bottom - selection.top, size.height)}
      ></div>
    {/if}
  </div>
  {#if size !== undefined && selection !== undefined}
    {#each CORNERS as corner (corner)}
      {const at = $derived(cornerPoint(selection, corner))}
      <Button
        type="button"
        look="icon"
        aria-label={labels[corner]}
        class="absolute -translate-1/2 touch-none rounded-control min-block-touch-target min-inline-touch-target"
        style="left: {share(at.x, size.width)}; top: {share(
          at.y,
          size.height,
        )};"
        onpointerdown={(event: PointerEvent) => {
          start(event, corner);
        }}
        onkeydown={(event: KeyboardEvent) => {
          nudge(event, corner);
        }}
      >
        <span class={["block-md inline-md", look.corner]} aria-hidden="true"
        ></span>
      </Button>
    {/each}
  {/if}
</div>
