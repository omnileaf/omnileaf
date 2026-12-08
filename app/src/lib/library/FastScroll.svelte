<script lang="ts">
  import { onMount, tick } from "svelte";
  import { on } from "svelte/events";

  import { dockedBarRoom } from "#lib/notices/toast-room.ts";
  import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

  const SCREENS_FOR_A_HANDLE = 8;
  const EDGE_GAP_PX = 2;
  const MOST_OF_THE_SCREEN_ABOVE_THE_TRACK = 0.4;
  const MOVES_ENDING = ["transitionend", "transitioncancel"] as const;
  /** Android's fast scroller lets its thumb go this long after the list comes to rest. */
  const RESTS_AFTER_MS = 1500;

  interface Frame {
    readonly top: number;
    readonly height: number;
    readonly end: number;
  }

  let {
    total,
    letterAt,
  }: {
    total: number | undefined;
    letterAt: (fraction: number) => string | undefined;
  } = $props();

  let anchor = $state<HTMLElement | null>(null);
  let handle = $state<HTMLElement | null>(null);
  let scroller: Element | undefined;
  let frame = $state<Frame | undefined>();
  let fraction = $state(0);
  let isLong = $state(false);
  let grabbedAt = $state<number | undefined>();
  let letter = $state<string | undefined>();
  let isScrolling = $state(false);
  let resting: ReturnType<typeof setTimeout> | undefined;
  const handleTop = $derived(
    frame === undefined
      ? 0
      : frame.top +
          fraction * Math.max(0, frame.height - (handle?.offsetHeight ?? 0)),
  );

  $effect(() => {
    if (total !== undefined) {
      void tick().then(follow);
    }
  });

  $effect(() => {
    if (grabbedAt === undefined) {
      return;
    }
    const now = letterAt(fraction);
    if (now !== undefined) {
      letter = now;
    }
  });

  function follow(): void {
    if (scroller === undefined || anchor === null) {
      return;
    }
    const range = scroller.scrollHeight - scroller.clientHeight;
    const box = scroller.getBoundingClientRect();
    const isPage = scroller === document.scrollingElement;
    const top = isPage ? 0 : box.top;
    const coversTop =
      anchor.getBoundingClientRect().top - top + scroller.scrollTop;
    const aboveTrack = Math.min(
      Math.max(0, coversTop),
      scroller.clientHeight * MOST_OF_THE_SCREEN_ABOVE_THE_TRACK,
    );
    isLong =
      scroller.scrollHeight >= scroller.clientHeight * SCREENS_FOR_A_HANDLE;
    if (grabbedAt === undefined) {
      fraction = range <= 0 ? 0 : scroller.scrollTop / range;
    }
    const underBar = Math.max(
      0,
      dockedBarRoom() - (window.innerHeight - (top + scroller.clientHeight)),
    );
    const measured = {
      top: top + aboveTrack,
      height: scroller.clientHeight - aboveTrack - underBar,
      end: isPage ? 0 : document.documentElement.clientWidth - box.right,
    };
    if (frame === undefined || !isSameFrame(frame, measured)) {
      frame = measured;
    }
  }

  function isSameFrame(shown: Frame, measured: Frame): boolean {
    return (
      shown.top === measured.top &&
      shown.height === measured.height &&
      shown.end === measured.end
    );
  }

  function isAroundTrack(moved: EventTarget | null): boolean {
    return moved instanceof Node && anchor !== null && moved.contains(anchor);
  }

  function followPlacementAround(shownAnchor: Element): () => void {
    let nextFrame: number | undefined;
    const placement = new MutationObserver(() => {
      nextFrame ??= requestAnimationFrame(() => {
        nextFrame = undefined;
        follow();
      });
    });
    for (
      let around = shownAnchor.parentElement;
      around !== null;
      around = around.parentElement
    ) {
      placement.observe(around, { attributeFilter: ["style"] });
    }
    return () => {
      placement.disconnect();
      if (nextFrame !== undefined) {
        cancelAnimationFrame(nextFrame);
      }
    };
  }

  function followLengthOf(page: Element): () => void {
    const growth = new ResizeObserver(follow);
    growth.observe(page);
    return () => {
      growth.disconnect();
    };
  }

  function wake(): void {
    isScrolling = true;
    clearTimeout(resting);
    resting = setTimeout(() => {
      isScrolling = false;
    }, RESTS_AFTER_MS);
  }

  function grab(event: PointerEvent): void {
    if (event.button !== 0 || handle === null) {
      return;
    }
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    grabbedAt = event.clientY - handle.getBoundingClientRect().top;
  }

  function drag(event: PointerEvent): void {
    if (
      grabbedAt === undefined ||
      scroller === undefined ||
      frame === undefined ||
      handle === null
    ) {
      return;
    }
    const travel = frame.height - handle.offsetHeight;
    const next = Math.min(
      1,
      Math.max(0, (event.clientY - grabbedAt - frame.top) / travel),
    );
    fraction = next;
    scroller.scrollTop = next * (scroller.scrollHeight - scroller.clientHeight);
  }

  function drop(): void {
    grabbedAt = undefined;
    letter = undefined;
    wake();
  }

  onMount(() => {
    if (anchor === null) {
      return;
    }
    scroller = scrollerOf(anchor);
    follow();
    const target = scroller === document.scrollingElement ? document : scroller;
    target.addEventListener("scroll", follow, { passive: true });
    target.addEventListener("scroll", wake, { passive: true });
    window.addEventListener("resize", follow, { passive: true });
    const stopFollowingMoves = MOVES_ENDING.map((ending) =>
      on(
        document,
        ending,
        (event) => {
          if (isAroundTrack(event.target)) {
            follow();
          }
        },
        { capture: true },
      ),
    );
    const stopFollowingPlacement = followPlacementAround(anchor);
    const stopFollowingLength =
      anchor.parentElement === null
        ? undefined
        : followLengthOf(anchor.parentElement);
    return () => {
      stopFollowingPlacement();
      stopFollowingLength?.();
      target.removeEventListener("scroll", follow);
      target.removeEventListener("scroll", wake);
      clearTimeout(resting);
      window.removeEventListener("resize", follow);
      for (const stop of stopFollowingMoves) {
        stop();
      }
    };
  });
</script>

<span bind:this={anchor} class="block"></span>
{#if isLong && frame !== undefined}
  <div
    bind:this={handle}
    data-fast-scroll-handle
    aria-hidden="true"
    class="fixed z-series-bar flex cursor-grab touch-none justify-end block-native-fast-scroll-thumb-length inline-fast-scroll-hit"
    style:inset-block-start="{handleTop}px"
    style:inset-inline-end="{frame.end + EDGE_GAP_PX}px"
    onpointerdown={grab}
    onpointermove={drag}
    onpointerup={drop}
    onpointercancel={drop}
  >
    <span
      class={[
        "rounded-full bg-native-fast-scroll-thumb block-native-fast-scroll-thumb-length android:max-medium:transition-opacity android:max-medium:duration-fade android:max-medium:ease-out",
        grabbedAt === undefined
          ? "inline-native-fast-scroll-thumb"
          : "inline-native-fast-scroll-thumb-grabbed",
        !isScrolling &&
          grabbedAt === undefined &&
          "android:max-medium:opacity-0",
      ]}
    ></span>
  </div>
  {#if grabbedAt !== undefined && letter !== undefined}
    <span
      data-fast-scroll-letter
      aria-hidden="true"
      class="fixed z-series-bar mbs-native-fast-scroll-letter-lift flex items-center justify-center rounded-native-fast-scroll-letter bg-native-fast-scroll-letter text-title font-bold text-native-on-fast-scroll-letter block-native-fast-scroll-letter inline-native-fast-scroll-letter android:text-native-large-title/native-large-title android:font-native-large-title android:tracking-native-large-title"
      style:inset-block-start="{handleTop}px"
      style:inset-inline-end="calc({frame.end + EDGE_GAP_PX}px +
      var(--spacing-fast-scroll-hit))"
    >
      {letter}
    </span>
  {/if}
{/if}
