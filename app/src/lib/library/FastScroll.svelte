<script lang="ts">
  import { onMount, tick } from "svelte";
  import { on } from "svelte/events";

  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { dockedBarRoom } from "#lib/notices/toast-room.ts";
  import { scrollerOf } from "#lib/virtual-grid/scroller.ts";

  const SCREENS_FOR_A_HANDLE = 8;
  const EDGE_GAP_PX = 2;
  const ANDROID_PHONE_EDGE_GAP_PX = 0;
  const MOST_OF_THE_SCREEN_ABOVE_THE_TRACK = 0.4;
  const MOVES_ENDING = ["transitionend", "transitioncancel"] as const;
  /** Android's fast scroller lets its thumb go this long after the list comes to rest. */
  const RESTS_AFTER_MS = 1500;
  const SCROLL_KEYS = new Set([
    "ArrowUp",
    "ArrowDown",
    "PageUp",
    "PageDown",
    "Home",
    "End",
    " ",
  ]);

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
  let hasFadedAway = $state(true);
  let isPointerDown = false;
  let isTouching = false;
  let isMovedByPerson = false;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const isShown = $derived(isScrolling || grabbedAt !== undefined);
  const androidPhone = new AndroidPhone();
  const edgeGap = $derived(
    androidPhone.isOn ? ANDROID_PHONE_EDGE_GAP_PX : EDGE_GAP_PX,
  );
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

  $effect(() => {
    if (isShown) {
      hasFadedAway = false;
    } else if (handle !== null && !isFading(handle)) {
      hasFadedAway = true;
    }
  });

  function isFading(shown: Element): boolean {
    const style = getComputedStyle(shown);
    return (
      Number.parseFloat(style.opacity) > 0 &&
      style.transitionDuration
        .split(",")
        .some((duration) => Number.parseFloat(duration) > 0)
    );
  }

  function noteFadedAway(event: TransitionEvent): void {
    if (
      event.target === handle &&
      event.propertyName === "opacity" &&
      !isShown
    ) {
      hasFadedAway = true;
    }
  }

  function noteFadeStopped(event: TransitionEvent): void {
    if (
      handle !== null &&
      event.target === handle &&
      event.propertyName === "opacity" &&
      !isShown
    ) {
      hasFadedAway = !isFading(handle);
    }
  }

  function restAfterwards(): void {
    clearTimeout(resting);
    resting = setTimeout(() => {
      isScrolling = false;
      isMovedByPerson = false;
    }, RESTS_AFTER_MS);
  }

  function wake(): void {
    isMovedByPerson = true;
    isScrolling = true;
    restAfterwards();
  }

  function wakeIfMovedByPerson(): void {
    if (isPointerDown || isTouching || isMovedByPerson) {
      wake();
    }
  }

  function noteMovingInput(): void {
    isMovedByPerson = true;
    restAfterwards();
  }

  function noteKey(event: Event): void {
    if (
      event instanceof KeyboardEvent &&
      !event.defaultPrevented &&
      SCROLL_KEYS.has(event.key)
    ) {
      noteMovingInput();
    }
  }

  function endTouch(): void {
    isTouching = false;
  }

  /** A touch's end goes to the node it started on, so it never reaches the window once the virtual grid has removed that node. */
  function noteTouch(event: Event): void {
    isTouching = true;
    const touched = event.target;
    if (touched === null) {
      return;
    }
    const stopListening = (["touchend", "touchcancel"] as const).map((ending) =>
      on(
        touched,
        ending,
        () => {
          endTouch();
          for (const stop of stopListening) {
            stop();
          }
        },
        { passive: true },
      ),
    );
  }

  function followPersonOn(target: EventTarget): () => void {
    const stops = [
      on(
        target,
        "pointerdown",
        () => {
          isPointerDown = true;
        },
        { passive: true },
      ),
      on(target, "touchstart", noteTouch, { passive: true }),
      on(target, "wheel", noteMovingInput, { passive: true }),
      on(target, "keydown", noteKey, { passive: true }),
      on(target, "scroll", wakeIfMovedByPerson, { passive: true }),
      ...(["pointerup", "pointercancel"] as const).map((ending) =>
        on(
          window,
          ending,
          () => {
            isPointerDown = false;
          },
          { passive: true },
        ),
      ),
      ...(["touchend", "touchcancel"] as const).map((ending) =>
        on(window, ending, endTouch, { passive: true }),
      ),
    ];
    return () => {
      for (const stop of stops) {
        stop();
      }
      clearTimeout(resting);
    };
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
    const stopFollowingPerson = followPersonOn(target);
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
      stopFollowingPerson();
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
    class={[
      "fixed z-series-bar flex cursor-grab touch-none justify-end block-native-fast-scroll-thumb-length inline-fast-scroll-hit android:max-medium:transition-opacity android:max-medium:duration-fade android:max-medium:ease-out",
      !isShown && "android:max-medium:opacity-0",
      !isShown && hasFadedAway && "android:max-medium:invisible",
    ]}
    style:inset-block-start="{handleTop}px"
    style:inset-inline-end="{frame.end + edgeGap}px"
    onpointerdown={grab}
    onpointermove={drag}
    onpointerup={drop}
    onpointercancel={drop}
    ontransitionend={noteFadedAway}
    ontransitioncancel={noteFadeStopped}
  >
    <span
      class={[
        "rounded-full bg-native-fast-scroll-thumb block-native-fast-scroll-thumb-length",
        androidPhone.isOn && "me-xs",
        grabbedAt === undefined
          ? "inline-native-fast-scroll-thumb"
          : "inline-native-fast-scroll-thumb-grabbed",
      ]}
    ></span>
  </div>
  {#if grabbedAt !== undefined && letter !== undefined}
    <span
      data-fast-scroll-letter
      aria-hidden="true"
      class="fixed z-series-bar mbs-native-fast-scroll-letter-lift flex items-center justify-center rounded-native-fast-scroll-letter bg-native-fast-scroll-letter text-title font-bold text-native-on-fast-scroll-letter block-native-fast-scroll-letter inline-native-fast-scroll-letter android:text-native-large-title/native-large-title android:font-native-large-title android:tracking-native-large-title android:max-medium:text-native-fast-scroll-letter-type/native-fast-scroll-letter-type android:max-medium:font-native-fast-scroll-letter-type android:max-medium:tracking-native-fast-scroll-letter-type"
      style:inset-block-start="{handleTop}px"
      style:inset-inline-end="calc({frame.end + edgeGap}px +
      var(--spacing-fast-scroll-hit))"
    >
      {letter}
    </span>
  {/if}
{/if}
