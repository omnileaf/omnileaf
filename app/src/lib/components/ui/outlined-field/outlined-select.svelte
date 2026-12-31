<script lang="ts" generics="Value extends string">
  import { Select as SelectPrimitive } from "bits-ui";
  import type { ClassValue, HTMLButtonAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    choiceOf,
    ChoiceSettling,
    MENU_ANCHOR_GAP_PX,
    type SelectChoice,
    SelectMenu,
  } from "#lib/components/ui/select-menu/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { OUTLINED_FIELD_LABEL } from "./looks.ts";

  const ARROW_SIZE = 24;

  const ownId = $props.id();

  let {
    id = ownId,
    label,
    labelClass = "bg-background",
    class: className,
    choices,
    value,
    placeholder,
    menuNote,
    menuClass = "inline-(--bits-select-anchor-width)",
    makesRoom = false,
    onChoose,
    onChoiceSettled,
    ...triggerProps
  }: Omit<HTMLButtonAttributes, "class" | "children" | "value" | "type"> & {
    id?: string;
    label: string;
    labelClass?: ClassValue;
    class?: ClassValue;
    choices: readonly SelectChoice<Value>[];
    value: Value;
    placeholder?: string | undefined;
    menuNote?: string | undefined;
    menuClass?: ClassValue;
    makesRoom?: boolean;
    onChoose: (value: Value) => void;
    onChoiceSettled?: () => void;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const roomsOnPhone = $derived(
    makesRoom && phoneOf(platform, width.current) === "android",
  );
  let field = $state<HTMLDivElement>();
  let trigger = $state<HTMLButtonElement | null>(null);
  let room = $state(0);

  const labelId = $derived(`${id}-label`);
  const settling = new ChoiceSettling(() => onChoiceSettled?.());
  const chosenLabel = $derived(choiceOf(choices, value)?.label ?? "");

  function tallestOf(panel: HTMLElement): number {
    const limit = getComputedStyle(panel).maxBlockSize;
    if (limit === "none") {
      return window.innerHeight;
    }
    const probe = document.createElement("div");
    probe.style.cssText = `position: fixed; visibility: hidden; block-size: ${limit}`;
    (panel.parentElement ?? document.body).append(probe);
    const tallest = probe.offsetHeight;
    probe.remove();
    return tallest;
  }

  function holdRoomFor(menuHeight: number | undefined): void {
    const panel = field?.closest<HTMLElement>("[role=dialog]");
    if (
      !roomsOnPhone ||
      menuHeight === undefined ||
      panel === null ||
      panel === undefined
    ) {
      room = 0;
      return;
    }
    const wanted = menuHeight + MENU_ANCHOR_GAP_PX;
    const spare = tallestOf(panel) - (panel.offsetHeight - room);
    room = spare < wanted ? 0 : wanted;
  }

  function takeOpening(isOpen: boolean): void {
    if (!isOpen) {
      return;
    }
    settling.menuOpened();
    if (trigger !== null && document.activeElement !== trigger) {
      trigger.focus({ preventScroll: true });
    }
  }

  function choose(picked: string): void {
    const choice = choiceOf(choices, picked);
    if (choice === undefined) {
      return;
    }
    const changed = choice.value !== value;
    onChoose(choice.value);
    if (changed) {
      settling.choiceChanged();
    }
  }
</script>

<div
  bind:this={field}
  data-slot="outlined-select"
  class={cn("group/outlined-select relative min-inline-none", className)}
  style:margin-block-end={room === 0 ? undefined : `${String(room)}px`}
>
  <label
    id={labelId}
    for={id}
    class={cn(
      OUTLINED_FIELD_LABEL,
      "pointer-events-none android:group-has-aria-expanded/outlined-select:text-accent",
      labelClass,
    )}
  >
    {label}
  </label>
  <SelectPrimitive.Root
    type="single"
    {value}
    onValueChange={choose}
    onOpenChange={takeOpening}
    onOpenChangeComplete={(isOpen: boolean) => {
      if (!isOpen) {
        settling.menuClosed();
      }
    }}
    items={[...choices]}
  >
    <SelectPrimitive.Trigger
      {id}
      bind:ref={trigger}
      class="flex items-center rounded-native-outlined-field border border-native-button-outline-edge bg-transparent py-md ps-lg pe-select-end text-start text-body outline-none block-auto inline-full min-block-native-outlined-field focus-visible:border-accent aria-expanded:border-accent android:py-android-field-lines android:tracking-native-row-title android:aria-expanded:inset-ring android:aria-expanded:inset-ring-accent"
      {...triggerProps}
    >
      {#if chosenLabel === "" && placeholder !== undefined}
        <span class="wrap-break-word text-muted min-inline-none">
          {placeholder}
        </span>
      {:else}
        <span class="wrap-break-word min-inline-none">{chosenLabel}</span>
      {/if}
    </SelectPrimitive.Trigger>
    <SelectMenu
      {choices}
      note={menuNote}
      onNaturalHeight={makesRoom ? holdRoomFor : undefined}
      aria-labelledby={labelId}
      class={menuClass}
    />
  </SelectPrimitive.Root>
  <Icon
    name="arrow-drop-down"
    size={ARROW_SIZE}
    class="pointer-events-none absolute inset-e-md inset-bs-1/2 -translate-y-1/2 text-muted android:duration-morph android:ease-emphasized android:group-has-aria-expanded/outlined-select:rotate-180 android:motion-navigation:transition-transform"
  />
</div>
