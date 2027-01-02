<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { Size } from "#lib/reader/page-fit.ts";

  import type { CoverPlacerLook } from "./change-cover-look.ts";
  import {
    COVER_HEIGHT_PER_WIDTH,
    drawnBehindFrame,
    movedBy,
    type Placing,
    type Point,
  } from "./cover-placing.ts";
  import { CoverTouch, type PlacedPart } from "./cover-touch.ts";

  let {
    url,
    look,
    isHeld,
    placed = $bindable(),
    onShown,
    onUnavailable,
  }: {
    url: string;
    look: CoverPlacerLook;
    /** Whether the picture stays where it is, as while the cover is being set. */
    isHeld: boolean;
    placed: PlacedPart | undefined;
    /** Called with the size the picture is drawn at once it shows. */
    onShown: (drawn: Size) => void;
    onUnavailable: () => void;
  } = $props();

  /** How much of the frame one press moves it over the picture. */
  const MOVE_STEP = 0.1;
  const MOVES = [
    { key: "ArrowUp", x: 0, y: -1, label: m.cover_move_up },
    { key: "ArrowDown", x: 0, y: 1, label: m.cover_move_down },
    { key: "ArrowLeft", x: -1, y: 0, label: m.cover_move_left },
    { key: "ArrowRight", x: 1, y: 0, label: m.cover_move_right },
  ] as const;
  type Move = (typeof MOVES)[number];
  const EDGES = {
    ArrowUp: "inset-x-none inset-bs-none",
    ArrowDown: "inset-x-none inset-be-none",
    ArrowLeft: "inset-y-none inset-s-none",
    ArrowRight: "inset-y-none inset-e-none",
  } as const satisfies Record<Move["key"], string>;

  let frame: HTMLDivElement | undefined = $state();
  const touch = new CoverTouch(
    () => (isHeld ? undefined : placed),
    (placing) => {
      place(placing);
    },
  );

  function place(placing: Placing | undefined): void {
    if (placed !== undefined && placing !== undefined && !isHeld) {
      placed = { size: placed.size, placing };
    }
  }

  function measure({ naturalWidth, naturalHeight }: HTMLImageElement): void {
    if (naturalWidth > 0 && naturalHeight > 0) {
      onShown({ width: naturalWidth, height: naturalHeight });
    } else {
      onUnavailable();
    }
  }

  function pointOn(event: PointerEvent): Point {
    const box = frame?.getBoundingClientRect() ?? new DOMRect();
    const width = Math.max(1, box.width);
    return {
      x: (event.clientX - box.left) / width,
      y: (event.clientY - box.top) / width,
    };
  }

  function press(
    event: PointerEvent & { currentTarget: HTMLDivElement },
  ): void {
    if (event.button === 0 && touch.press(event.pointerId, pointOn(event))) {
      event.stopPropagation();
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  }

  function moved({ x, y }: Move): Placing | undefined {
    if (placed === undefined) {
      return undefined;
    }
    const step = MOVE_STEP * placed.placing.width;
    return movedBy(placed.placing, placed.size, {
      x: x * step,
      y: y * step * COVER_HEIGHT_PER_WIDTH,
    });
  }

  function isAtEnd(to: Move): boolean {
    const next = moved(to);
    return (
      next?.left === placed?.placing.left && next?.top === placed?.placing.top
    );
  }

  function nudge(event: KeyboardEvent): void {
    const to = MOVES.find(({ key }) => key === event.key);
    if (to !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      place(moved(to));
    }
  }
</script>

<div
  data-cover-stage
  role="presentation"
  dir="ltr"
  class={[
    "@container-size relative grid touch-none place-items-center overflow-hidden bg-native-card select-none",
    look.stage,
  ]}
  onpointerdown={press}
  onpointermove={(event) => {
    touch.move(event.pointerId, pointOn(event), frame?.clientWidth ?? 0);
  }}
  onpointerup={(event) => {
    touch.lift(event.pointerId);
  }}
  onpointercancel={(event) => {
    touch.cancel(event.pointerId);
  }}
>
  <div
    bind:this={frame}
    data-cover-frame
    role="group"
    aria-label={m.cover_place_frame()}
    class={["relative aspect-cover", look.frame]}
  >
    <img
      src={url}
      alt=""
      draggable="false"
      class={[
        "pointer-events-none absolute inset-s-none inset-bs-none origin-top-left",
        placed === undefined && "invisible",
      ]}
      style={placed === undefined
        ? undefined
        : drawnBehindFrame(placed.placing, placed.size)}
      onload={(event) => {
        if (event.currentTarget instanceof HTMLImageElement) {
          measure(event.currentTarget);
        }
      }}
      onerror={onUnavailable}
    />
    <div
      aria-hidden="true"
      class="pointer-events-none absolute inset-none rounded-native-cover outline-2 outline-reader-white"
      style:box-shadow="0 0 0 100vmax var(--overlay)"
    ></div>
    {#if placed !== undefined}
      {#each MOVES as to (to.key)}
        <Button
          type="button"
          variant="secondary"
          iconOnly
          label={to.label()}
          aria-disabled={isHeld || isAtEnd(to)}
          class={[
            "absolute m-auto opacity-0 focus-visible:opacity-100",
            EDGES[to.key],
          ]}
          onkeydown={nudge}
          onclick={(event: MouseEvent) => {
            if (event.detail === 0) {
              place(moved(to));
            }
          }}
        />
      {/each}
    {/if}
  </div>
</div>
