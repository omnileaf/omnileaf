<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { LongPress } from "#lib/components/long-press.ts";

  import { TOUCH_SLOP_PX } from "../touch-slop.ts";

  let {
    noteItem,
    opensOnHold = false,
    disabled = false,
    class: className,
    onkeydown,
    children,
  }: {
    /** Notes the item under a press as the menu's own, or answers that nothing there has a menu. */
    noteItem: (pressed: Element) => boolean;
    opensOnHold?: boolean;
    disabled?: boolean;
    class?: ClassValue;
    onkeydown?: (event: KeyboardEvent) => void;
    children: Snippet;
  } = $props();

  const hold = new LongPress();

  $effect(() => {
    if (disabled) {
      hold.released();
    }
  });

  function noteOrStayClosed(event: MouseEvent): void {
    if (disabled) {
      return;
    }
    hold.released();
    if (!(event.target instanceof Element) || !noteItem(event.target)) {
      event.preventDefault();
    }
  }

  function startHold(event: PointerEvent): void {
    hold.pointerWentDown(event);
    const { target, clientX, clientY } = event;
    if (!opensOnHold || disabled || target === null) {
      return;
    }
    hold.pressed(event, () => {
      target.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          cancelable: true,
          clientX,
          clientY,
        }),
      );
    });
  }

  function moveHold(event: PointerEvent): void {
    hold.moved(event, (travel) => travel > TOUCH_SLOP_PX);
  }

  function endHold(event: PointerEvent): void {
    hold.released(event);
  }

  /** Bits UI opens the menu by itself after a held touch or pen, with no word of what was pressed, so only the contextmenu event is left to open it. */
  function withoutOwnHold(
    props: Record<string, unknown>,
  ): Record<string, unknown> {
    return { ...props, onpointerdown: startHold };
  }
</script>

<ContextMenuPrimitive.Trigger
  {disabled}
  class={className}
  oncontextmenu={noteOrStayClosed}
  {onkeydown}
>
  {#snippet child({ props }: { props: Record<string, unknown> })}
    <div
      {...withoutOwnHold(props)}
      onpointermove={moveHold}
      onpointerup={endHold}
      onpointercancel={endHold}
      onclickcapture={(event) => {
        hold.clicked(event);
      }}
    >
      {@render children()}
    </div>
  {/snippet}
</ContextMenuPrimitive.Trigger>
