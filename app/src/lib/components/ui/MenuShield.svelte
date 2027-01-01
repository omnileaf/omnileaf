<script lang="ts">
  import { on } from "svelte/events";

  import { afterNextPaint } from "#lib/page/after-next-paint.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { NO_INSETS, type ScreenEdges } from "#lib/page/safe-area.ts";

  let { safeArea = $bindable(NO_INSETS) }: { safeArea?: ScreenEdges } =
    $props();

  const BEFORE_OPEN_MENU =
    ':has(+ [data-bits-floating-content-wrapper] > [data-state="open"])';

  let pointerId = $state<number>();

  function consume(event: Event): void {
    event.preventDefault();
    event.stopPropagation();
  }

  /** Bits UI dismisses on a primary mouse press, but waits for a click after touch and ignores a secondary press outside a menu. */
  function ownPress(shield: HTMLDivElement): () => void {
    return on(shield, "pointerdown", (event) => {
      if (!event.isTrusted) {
        return;
      }
      consume(event);
      if (pointerId !== undefined) {
        return;
      }
      pointerId = event.pointerId;
      if (event.pointerType !== "mouse") {
        shield.setPointerCapture(pointerId);
      }
      shield.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          cancelable: true,
          clientX: event.clientX,
          clientY: event.clientY,
          pointerType: "mouse",
        }),
      );
    });
  }

  /** Chromium can hit-test a tap's compatibility click after pointerup has hidden the shield. */
  function blocksTouchClick(shield: HTMLDivElement): () => void {
    return on(shield, "touchstart", consume, { passive: false });
  }

  /** Its own padding is the safe area, so a menu learns its room without a probe that would restyle the page on every open. */
  function reportsSafeArea(shield: HTMLDivElement): () => void {
    const report = () => {
      const style = getComputedStyle(shield);
      safeArea = {
        top: Number.parseFloat(style.paddingTop),
        right: Number.parseFloat(style.paddingRight),
        bottom: Number.parseFloat(style.paddingBottom),
        left: Number.parseFloat(style.paddingLeft),
      };
    };
    if (currentPlatform() === "android" && !shield.matches(BEFORE_OPEN_MENU)) {
      afterNextPaint(report);
    } else {
      report();
    }
    const observer = new ResizeObserver(report);
    observer.observe(shield);
    return () => {
      observer.disconnect();
    };
  }

  /** WebKit can deliver the mouse release to another document before the pointer returns here. */
  function resumeMouse(event: PointerEvent): void {
    if (event.pointerType === "mouse" && event.buttons === 0) {
      finish(event);
    }
  }

  function finish(event: PointerEvent): void {
    if (pointerId === event.pointerId) {
      pointerId = undefined;
    }
  }
</script>

<div
  {@attach ownPress}
  {@attach blocksTouchClick}
  {@attach reportsSafeArea}
  data-menu-shield
  data-pressed={pointerId === undefined ? undefined : ""}
  aria-hidden="true"
  class="pointer-events-auto fixed inset-none z-menu touch-none ps-safe-start pe-safe-end pbs-safe-top pbe-safe-bottom"
  onpointermove={resumeMouse}
  onlostpointercapture={finish}
  onpointerup={finish}
  onpointercancel={finish}
  onclick={consume}
  onauxclick={consume}
  oncontextmenu={consume}
></div>
