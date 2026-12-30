<script lang="ts" generics="Id">
  import { type Snippet, tick } from "svelte";
  import type { ClassValue, HTMLAnchorAttributes } from "svelte/elements";

  import { navigateFrom, navigateTo } from "#lib/navigation/navigate-to.ts";
  import type { ResolvedPathname } from "$app/types";
  import { LongPress } from "#lib/components/long-press.ts";
  import type { Selection } from "#lib/page/selection.svelte.ts";

  const FOCUS_RING =
    "rounded-cover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  let {
    id,
    href,
    title,
    selection,
    order,
    class: className,
    focusRing = FOCUS_RING,
    picksOnClick = false,
    crossesHoldSlop,
    isInactive = false,
    onActivate,
    children,
    onpointerdown,
    onpointermove,
    onpointerup,
    onpointercancel,
    onpointerleave,
    onclick,
    onkeydown,
    ...rest
  }: Omit<HTMLAnchorAttributes, "class" | "href"> & {
    id: Id;
    href: ResolvedPathname;
    title: string;
    selection: Selection<Id> | undefined;
    order: () => readonly Id[];
    class?: ClassValue;
    focusRing?: string | undefined;
    picksOnClick?: boolean;
    crossesHoldSlop?: ((travel: number) => boolean) | undefined;
    isInactive?: boolean;
    onActivate?: (() => void) | undefined;
    children: Snippet;
  } = $props();

  const longPress = new LongPress();
  let element: HTMLElement | undefined = $state();
  const choosesOnClick = $derived(picksOnClick && selection !== undefined);

  $effect(() => {
    if (isInactive) {
      longPress.released();
    }
  });

  function movePress(event: PointerEvent): void {
    if (crossesHoldSlop !== undefined) {
      longPress.moved(event, crossesHoldSlop);
    }
  }

  function releasePress(event: PointerEvent): void {
    longPress.released(event);
  }

  function liftPress(event: PointerEvent): void {
    movePress(event);
    releasePress(event);
  }

  function isPlainPointerClick(event: MouseEvent): boolean {
    return (
      event.detail > 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey
    );
  }

  async function startPickingFromKeys(event: KeyboardEvent): Promise<void> {
    if (event.key !== " " || selection === undefined) {
      return;
    }
    event.preventDefault();
    selection.begin(id);
    await tick();
    element?.focus();
  }

  function open(): void {
    void (element === undefined
      ? navigateTo(href)
      : navigateFrom(href, element));
  }

  function opensOnReturn(event: KeyboardEvent): void {
    if (
      choosesOnClick &&
      event.key === "Enter" &&
      !event.repeat &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.shiftKey &&
      !event.altKey
    ) {
      event.preventDefault();
      open();
    }
  }

  function opensOnDoubleClick(): void {
    if (choosesOnClick) {
      open();
    }
  }

  function pick(event: MouseEvent): void {
    if (event.shiftKey) {
      selection?.extendTo(id, order());
    } else if (choosesOnClick && isPlainPointerClick(event)) {
      selection?.chooseOnly(id);
    } else {
      selection?.toggle(id);
    }
    if (choosesOnClick) {
      element?.focus();
    }
  }

  async function chooseFromClick(event: MouseEvent): Promise<void> {
    if (
      !choosesOnClick ||
      selection === undefined ||
      event.defaultPrevented ||
      !isPlainPointerClick(event)
    ) {
      return;
    }
    event.preventDefault();
    selection.chooseOnly(id);
    await tick();
    element?.focus();
  }

  function startPicking(event: MouseEvent): void {
    if (selection === undefined) {
      return;
    }
    event.preventDefault();
    selection.begin();
    pick(event);
  }
</script>

{#if selection?.isSelecting === true}
  <button
    {@attach longPress.watchTarget}
    bind:this={element}
    data-pickable-link
    data-pickable-href={href}
    type="button"
    role="checkbox"
    aria-checked={selection.has(id)}
    aria-label={title}
    class={["text-start inline-full", focusRing, className]}
    onpointerdown={(event) => {
      longPress.pointerWentDown(event);
      if (crossesHoldSlop !== undefined) {
        longPress.pressed(event);
      }
    }}
    onpointermove={movePress}
    onpointerup={liftPress}
    onpointercancel={releasePress}
    onpointerleave={releasePress}
    onclick={(event) => {
      longPress.clicked(event);
      if (!event.defaultPrevented) {
        pick(event);
      }
    }}
    ondblclick={opensOnDoubleClick}
    onkeydown={opensOnReturn}
  >
    {@render children()}
  </button>
{:else if onActivate !== undefined}
  <button
    {@attach longPress.watchTarget}
    bind:this={element}
    data-pickable-link
    type="button"
    class={["text-start", focusRing, className]}
    onpointerdown={(event) => {
      longPress.pointerWentDown(event);
      longPress.pressed(event, () => {
        selection?.begin(id);
      });
    }}
    onpointermove={movePress}
    onpointerup={liftPress}
    onpointercancel={releasePress}
    onpointerleave={releasePress}
    onclick={(event) => {
      longPress.clicked(event);
      if (event.defaultPrevented) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.shiftKey) {
        startPicking(event);
        return;
      }
      onActivate();
    }}
    onkeydown={startPickingFromKeys}
  >
    {@render children()}
  </button>
{:else}
  <a
    {...rest}
    {@attach longPress.watchTarget}
    bind:this={element}
    data-pickable-link
    {href}
    class={[focusRing, className]}
    onpointerdown={(event) => {
      onpointerdown?.(event);
      longPress.pointerWentDown(event);
      longPress.pressed(event, () => {
        selection?.begin(id);
      });
    }}
    onpointermove={(event) => {
      onpointermove?.(event);
      movePress(event);
    }}
    onpointerup={(event) => {
      onpointerup?.(event);
      liftPress(event);
    }}
    onpointercancel={(event) => {
      onpointercancel?.(event);
      longPress.released(event);
    }}
    onpointerleave={(event) => {
      onpointerleave?.(event);
      longPress.released(event);
    }}
    ondblclick={opensOnDoubleClick}
    onkeydown={(event) => {
      onkeydown?.(event);
      opensOnReturn(event);
      void startPickingFromKeys(event);
    }}
    onclick={(event) => {
      longPress.clicked(event);
      if (event.defaultPrevented) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.shiftKey) {
        startPicking(event);
        return;
      }
      onclick?.(event);
      void chooseFromClick(event);
    }}
  >
    {@render children()}
  </a>
{/if}
