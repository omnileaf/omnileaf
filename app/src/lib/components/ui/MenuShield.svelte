<script lang="ts">
  import { on } from "svelte/events";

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
      shield.setPointerCapture(pointerId);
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

  function finish(event: PointerEvent): void {
    if (pointerId === event.pointerId) {
      pointerId = undefined;
    }
  }
</script>

<div
  {@attach ownPress}
  data-menu-shield
  data-pressed={pointerId === undefined ? undefined : ""}
  aria-hidden="true"
  class="pointer-events-auto fixed inset-none z-menu touch-none"
  onlostpointercapture={finish}
  onpointerup={finish}
  onpointercancel={finish}
  onclick={consume}
  onauxclick={consume}
  oncontextmenu={consume}
></div>
