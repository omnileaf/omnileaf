<script lang="ts" generics="Id">
  import { type Snippet, tick } from "svelte";
  import type { ClassValue, HTMLAnchorAttributes } from "svelte/elements";

  import { navigateFrom, navigateTo } from "#lib/navigation/navigate-to.ts";
  import type { ResolvedPathname } from "$app/types";
  import { LongPress } from "#lib/components/long-press.ts";
  import { endPress } from "#lib/components/ui/ripple/press-end.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import type { Selection } from "#lib/page/selection.svelte.ts";

  const MIDDLE_BUTTON = 1;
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

  /** An Android cover stays the same element as picking begins and ends, as making every cover in view again held the phone up. */
  const staysOneElement = currentPlatform() === "android";

  const longPress = new LongPress();
  let element: HTMLElement | undefined = $state();
  const isPicking = $derived(selection?.isSelecting === true);
  const linkOrCheckbox = $derived(
    isPicking
      ? {
          role: "checkbox",
          "aria-checked": selection?.has(id) === true,
          "aria-label": title,
        }
      : rest,
  );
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

  function pickHeld(): void {
    if (element !== undefined && selection !== undefined && staysOneElement) {
      endPress(element);
    }
    selection?.begin(id);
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

  function pick(event: MouseEvent | KeyboardEvent): void {
    if (event.shiftKey) {
      selection?.extendTo(id, order());
    } else if (
      choosesOnClick &&
      event instanceof MouseEvent &&
      isPlainPointerClick(event)
    ) {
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

  function pressWhilePicking(event: PointerEvent): void {
    longPress.pointerWentDown(event);
    if (crossesHoldSlop !== undefined) {
      longPress.pressed(event);
    }
  }

  function clickWhilePicking(event: MouseEvent): void {
    longPress.clicked(event);
    if (!event.defaultPrevented) {
      event.preventDefault();
      pick(event);
    }
  }

  function pickFromKeys(event: KeyboardEvent): void {
    if (event.key !== " " && event.key !== "Enter") {
      return;
    }
    event.preventDefault();
    if (!event.repeat) {
      pick(event);
    }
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

{#if isPicking && selection !== undefined && (!staysOneElement || onActivate !== undefined)}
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
    onpointerdown={pressWhilePicking}
    onpointermove={movePress}
    onpointerup={liftPress}
    onpointercancel={releasePress}
    onpointerleave={releasePress}
    onclick={clickWhilePicking}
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
    {...linkOrCheckbox}
    {@attach longPress.watchTarget}
    bind:this={element}
    data-pickable-link
    {href}
    class={[focusRing, className]}
    onpointerdown={(event) => {
      if (isPicking) {
        pressWhilePicking(event);
        return;
      }
      onpointerdown?.(event);
      longPress.pointerWentDown(event);
      longPress.pressed(event, pickHeld);
    }}
    onpointermove={(event) => {
      if (!isPicking) {
        onpointermove?.(event);
      }
      movePress(event);
    }}
    onpointerup={(event) => {
      if (!isPicking) {
        onpointerup?.(event);
      }
      liftPress(event);
    }}
    onpointercancel={(event) => {
      if (!isPicking) {
        onpointercancel?.(event);
      }
      releasePress(event);
    }}
    onpointerleave={(event) => {
      if (!isPicking) {
        onpointerleave?.(event);
      }
      releasePress(event);
    }}
    ondblclick={opensOnDoubleClick}
    onkeydown={(event) => {
      if (isPicking) {
        pickFromKeys(event);
        return;
      }
      onkeydown?.(event);
      opensOnReturn(event);
      void startPickingFromKeys(event);
    }}
    onclick={(event) => {
      if (isPicking) {
        clickWhilePicking(event);
        return;
      }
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
    onauxclick={(event) => {
      if (isPicking && event.button === MIDDLE_BUTTON) {
        event.preventDefault();
      }
    }}
  >
    {@render children()}
  </a>
{/if}
