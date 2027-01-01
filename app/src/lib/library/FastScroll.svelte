<script lang="ts">
  import { onMount, tick } from "svelte";
  import { on } from "svelte/events";

  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { takePhoneForm } from "#lib/page/breakpoints.ts";
  import { dockedBarRoom } from "#lib/notices/toast-room.ts";
  import { followFingers, isTouched } from "#lib/virtual-grid/fingers.ts";
  import { jumpToTop } from "#lib/virtual-grid/go-to-top.ts";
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

  interface Reading {
    readonly frame: Frame;
    readonly fraction: number;
    readonly isLong: boolean;
    readonly handleLength: number;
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
  let handleLength = $state(0);
  let isLong = $state(false);
  let grabbedAt = $state<number | undefined>();
  let letter = $state<string | undefined>();
  let isScrolling = $state(false);
  let hasFadedAway = $state(true);
  let isPointerDown = false;
  let isMovedByPerson = false;
  let awaitingFrame: Reading | undefined;
  let showing: number | undefined;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const isShown = $derived(isScrolling || grabbedAt !== undefined);
  const phoneForm = takePhoneForm();
  const androidPhone = new AndroidPhone();
  const edgeGap = $derived(
    androidPhone.isOn ? ANDROID_PHONE_EDGE_GAP_PX : EDGE_GAP_PX,
  );
  const handleTop = $derived(
    frame === undefined
      ? 0
      : onAWholePixel(
          frame.top + fraction * Math.max(0, frame.height - handleLength),
        ),
  );

  /** A transform draws between the screen's pixels, which would soften the handle's edges. */
  function onAWholePixel(px: number): number {
    return Math.round(px * devicePixelRatio) / devicePixelRatio;
  }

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

  $effect(() => {
    if (handle !== null) {
      handleLength = handle.offsetHeight;
    }
  });

  function read(): Reading | undefined {
    if (scroller === undefined || anchor === null) {
      return undefined;
    }
    const range = scroller.scrollHeight - scroller.clientHeight;
    const box = scroller.getBoundingClientRect();
    const isPage = scroller === document.scrollingElement;
    const coversEnd =
      anchor.closest("[data-beside-panel]")?.getBoundingClientRect().right ??
      box.right;
    const top = isPage ? 0 : box.top;
    const coversTop =
      anchor.getBoundingClientRect().top - top + scroller.scrollTop;
    const aboveTrack = Math.min(
      Math.max(0, coversTop),
      scroller.clientHeight * MOST_OF_THE_SCREEN_ABOVE_THE_TRACK,
    );
    const underBar = Math.max(
      0,
      dockedBarRoom() - (window.innerHeight - (top + scroller.clientHeight)),
    );
    return {
      frame: {
        top: top + aboveTrack,
        height: scroller.clientHeight - aboveTrack - underBar,
        end: isPage ? 0 : document.documentElement.clientWidth - coversEnd,
      },
      fraction: range <= 0 ? 0 : scroller.scrollTop / range,
      isLong:
        scroller.scrollHeight >= scroller.clientHeight * SCREENS_FOR_A_HANDLE,
      handleLength: handle?.offsetHeight ?? 0,
    };
  }

  function show(reading: Reading): void {
    isLong = reading.isLong;
    handleLength = reading.handleLength;
    if (grabbedAt === undefined) {
      fraction = reading.fraction;
    }
    if (frame === undefined || !isSameFrame(frame, reading.frame)) {
      frame = reading.frame;
    }
  }

  function follow(): void {
    awaitingFrame = undefined;
    const reading = read();
    if (reading !== undefined) {
      show(reading);
    }
  }

  /** Every other listener told of a scroll reads the page too, so the handle moves only in the frame that follows them. */
  function followScroll(): void {
    awaitingFrame = read();
    showing ??= requestAnimationFrame(() => {
      showing = undefined;
      if (awaitingFrame !== undefined) {
        show(awaitingFrame);
        awaitingFrame = undefined;
      }
    });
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
    if (isPointerDown || isTouched() || isMovedByPerson) {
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
    const travel = frame.height - handleLength;
    const next = Math.min(
      1,
      Math.max(0, (event.clientY - grabbedAt - frame.top) / travel),
    );
    fraction = next;
    if (next === 0) {
      jumpToTop(scroller);
    } else {
      scroller.scrollTop =
        next * (scroller.scrollHeight - scroller.clientHeight);
    }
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
    followFingers();
    const held = scrollerOf(anchor);
    scroller = held;
    held.setAttribute("data-fast-scroll", "");
    follow();
    const target = scroller === document.scrollingElement ? document : scroller;
    target.addEventListener("scroll", followScroll, { passive: true });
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
      held.removeAttribute("data-fast-scroll");
      stopFollowingPlacement();
      stopFollowingLength?.();
      target.removeEventListener("scroll", followScroll);
      if (showing !== undefined) {
        cancelAnimationFrame(showing);
      }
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
    {...phoneForm}
    aria-hidden="true"
    class={[
      "fixed inset-bs-none z-series-bar flex cursor-grab touch-none justify-end block-native-fast-scroll-thumb-length inline-fast-scroll-hit android:max-medium:transition-opacity android:max-medium:duration-fade android:max-medium:ease-out",
      !isShown && "android:max-medium:opacity-0",
      !isShown && hasFadedAway && "android:max-medium:invisible",
    ]}
    style:transform="translateY({handleTop}px)"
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
      {...phoneForm}
      aria-hidden="true"
      class="fixed inset-bs-none z-series-bar mbs-native-fast-scroll-letter-lift flex items-center justify-center rounded-native-fast-scroll-letter bg-native-fast-scroll-letter text-title font-bold text-native-on-fast-scroll-letter block-native-fast-scroll-letter inline-native-fast-scroll-letter android:text-native-large-title/native-large-title android:font-native-large-title android:tracking-native-large-title android:max-medium:text-native-fast-scroll-letter-type/native-fast-scroll-letter-type android:max-medium:font-native-fast-scroll-letter-type android:max-medium:tracking-native-fast-scroll-letter-type"
      style:transform="translateY({handleTop}px)"
      style:inset-inline-end="calc({frame.end + edgeGap}px +
      var(--spacing-fast-scroll-hit))"
    >
      {letter}
    </span>
  {/if}
{/if}
