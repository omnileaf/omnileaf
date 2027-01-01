<script lang="ts" generics="Value extends string">
  import { Check } from "@lucide/svelte";
  import { Select as SelectPrimitive } from "bits-ui";
  import { on } from "svelte/events";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { menuLook } from "#lib/components/ui/menu-look.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { countsAsOpenMenu } from "#lib/notices/open-overlays.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import {
    gapInsideSafeArea,
    NO_INSETS,
    type ScreenEdges,
  } from "#lib/page/safe-area.ts";

  import { takesTapsUnderReveal } from "../menu-reveal-taps.ts";
  import MenuLayers from "../MenuLayers.svelte";
  import MenuShield from "../MenuShield.svelte";
  import {
    MENU_ANCHOR_GAP_PX,
    type SelectChoice,
    type SelectName,
  } from "./select-choice.ts";

  const CHECK_SIZE = 20;
  const SCREEN_EDGE_GAP_PX = 8;

  let {
    choices,
    note,
    optionClass,
    align = "center",
    class: className,
    onNaturalHeight,
    ...name
  }: SelectName & {
    choices: readonly SelectChoice<Value>[];
    note?: string | undefined;
    optionClass?: ClassValue | undefined;
    align?: "start" | "center" | "end";
    class?: ClassValue;
    onNaturalHeight?: ((px: number | undefined) => void) | undefined;
  } = $props();

  const look = menuLook(currentPlatform());
  const noteId = $props.id();
  let safeArea: ScreenEdges = $state.raw(NO_INSETS);
  let portalOrigin = $state<HTMLElement>();
  const portalTarget = $derived(
    portalOrigin?.closest("[data-dialog-content]")?.parentElement ??
      portalOrigin?.closest<HTMLElement>("[data-theme]:not(html)") ??
      "body",
  );
  const holdsTouchHighlight = currentPlatform() === "android";
  const REVEALING_KEYS = new Set(["ArrowDown", "ArrowUp", "Enter", " "]);
  let opensFromTouch = false;
  let isUntouched = $state(false);

  function watchOpening(): () => void {
    const offPointer = on(
      window,
      "pointerdown",
      (event) => {
        opensFromTouch = event.pointerType === "touch";
      },
      { capture: true },
    );
    const offKey = on(
      window,
      "keydown",
      (event) => {
        opensFromTouch = false;
        if (!isUntouched) {
          return;
        }
        isUntouched = false;
        if (REVEALING_KEYS.has(event.key)) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      { capture: true },
    );
    return () => {
      offPointer();
      offKey();
    };
  }

  function holdsHighlightUntilUsed(content: HTMLElement): () => void {
    isUntouched = holdsTouchHighlight && opensFromTouch;
    const usedBy = (event: PointerEvent): void => {
      if (event.pointerType !== "touch") {
        isUntouched = false;
      }
    };
    const offPress = on(content, "pointerdown", usedBy);
    const offMove = on(content, "pointermove", usedBy);
    return () => {
      offPress();
      offMove();
      isUntouched = false;
    };
  }

  function reportsNaturalHeight(content: HTMLElement): () => void {
    const report = onNaturalHeight;
    const viewport = content.querySelector("[data-select-viewport]");
    if (report === undefined || viewport === null) {
      return () => undefined;
    }
    const observer = new ResizeObserver(() => {
      report(
        content.offsetHeight - viewport.clientHeight + viewport.scrollHeight,
      );
    });
    observer.observe(content);
    observer.observe(viewport);
    return () => {
      observer.disconnect();
      report(undefined);
    };
  }
  $effect(watchOpening);
</script>

<span hidden bind:this={portalOrigin}></span>
<SelectPrimitive.Portal to={portalTarget}>
  <MenuLayers>
    <MenuShield bind:safeArea />
    <SelectPrimitive.Content
      {@attach closesOnBack}
      {@attach countsAsOpenMenu}
      {@attach holdsHighlightUntilUsed}
      {@attach reportsNaturalHeight}
      {@attach takesTapsUnderReveal}
      {...name}
      aria-describedby={note === undefined ? undefined : noteId}
      {align}
      sideOffset={MENU_ANCHOR_GAP_PX}
      collisionPadding={gapInsideSafeArea(SCREEN_EDGE_GAP_PX, safeArea)}
      class={cn(
        "z-menu flex flex-col rounded-menu border border-menu-edge bg-menu p-menu-pad text-foreground menu-grow fade-motion shadow-menu backdrop-blur-menu duration-flyout ease-flyout outline-none max-block-(--bits-select-content-available-height) android:max-medium:fade-when-reduced",
        look.surface,
        look.dropDownSurface,
        className,
      )}
    >
      <SelectPrimitive.Viewport class="flex flex-col">
        <div role="none" class="flex shrink-0 flex-col">
          {#each choices as choice (choice.value)}
            <SelectPrimitive.Item
              value={choice.value}
              label={choice.label}
              disabled={choice.disabled ?? false}
            >
              {#snippet child({ props, selected })}
                <div
                  {...props}
                  aria-disabled={choice.disabled === true ? true : undefined}
                  data-highlighted={isUntouched
                    ? undefined
                    : props["data-highlighted"]}
                  data-state={selected ? "checked" : "unchecked"}
                  class={cn(
                    "flex cursor-default items-center gap-sm rounded-menu-item px-menu-item-inline text-label outline-none select-none min-block-menu-item data-highlighted:bg-menu-highlight data-highlighted:text-on-menu-highlight",
                    look.item,
                    look.dropDownItem,
                    look.chosenItem,
                    optionClass,
                  )}
                >
                  <span
                    lang={choice.lang}
                    class={["flex-1", look.dropDownName]}
                  >
                    {choice.label}
                  </span>
                  <Check
                    size={CHECK_SIZE}
                    aria-hidden="true"
                    class={[
                      "shrink-0",
                      look.check,
                      !selected && ["invisible", look.dropDownUncheckedCheck],
                    ]}
                  />
                </div>
              {/snippet}
            </SelectPrimitive.Item>
          {/each}
        </div>
        {#if note !== undefined}
          <div
            role="none"
            class="mx-native-menu-rule-inline my-native-menu-rule-block shrink-0 border-bs border-native-menu-rule"
          ></div>
          <div
            id={noteId}
            role="none"
            class="shrink-0 px-native-menu-item-inline pbs-sm pbe-xs text-native-bar-subtitle/native-bar-subtitle font-native-bar-subtitle tracking-native-bar-subtitle text-muted"
          >
            {note}
          </div>
        {/if}
      </SelectPrimitive.Viewport>
    </SelectPrimitive.Content>
  </MenuLayers>
</SelectPrimitive.Portal>
