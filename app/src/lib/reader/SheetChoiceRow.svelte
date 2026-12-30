<script lang="ts" generics="Value extends string">
  import { Select as SelectPrimitive } from "bits-ui";
  import type { Snippet } from "svelte";
  import type { HTMLButtonAttributes } from "svelte/elements";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    choiceOf,
    ChoiceSettling,
    type SelectChoice,
    SelectMenu,
  } from "#lib/components/ui/select-menu/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import {
    SHEET_ROW,
    SHEET_ROW_ICON_SIZE,
    SHEET_ROW_LABEL,
    SHEET_ROW_NOTE,
  } from "./sheet-row-look.ts";

  const CHEVRON_SIZE = 16;
  const ownId = $props.id();

  let {
    id = ownId,
    label,
    choices,
    value,
    note,
    isCrowded = false,
    isOneLine = false,
    disabled = false,
    "aria-describedby": describedBy,
    onChoose,
    onChoiceSettled,
    actions,
    ...triggerProps
  }: Omit<HTMLButtonAttributes, "class" | "children" | "value" | "type"> & {
    id?: string;
    label: string;
    choices: readonly SelectChoice<Value>[];
    value: Value;
    note?: string | undefined;
    isCrowded?: boolean;
    isOneLine?: boolean;
    onChoose: (value: Value) => void;
    onChoiceSettled?: () => void;
    actions?: Snippet | undefined;
  } = $props();

  const isIos = currentPlatform() === "ios";
  let trigger = $state<HTMLButtonElement | null>(null);

  const labelId = $derived(`${id}-label`);
  const noteId = $derived(`${id}-note`);
  const settling = new ChoiceSettling(() => onChoiceSettled?.());
  const chosenLabel = $derived(choiceOf(choices, value)?.label ?? "");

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

<div data-slot="setting-row" class={[SHEET_ROW, disabled && "opacity-50"]}>
  <label id={labelId} for={id} class={SHEET_ROW_LABEL}>{label}</label>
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
    <div
      class="flex flex-1 basis-sheet-choice-room items-center justify-end min-inline-none"
    >
      <SelectPrimitive.Trigger
        {id}
        bind:ref={trigger}
        {disabled}
        aria-describedby={note === undefined ? describedBy : noteId}
        class={[
          "group/sheet-choice flex ripple items-center justify-between gap-sm rounded-full bg-android-container-highest px-md py-icon-gap text-start text-label tracking-normal max-inline-full min-block-native-target focus-visible:outline-2 focus-visible:outline-accent ios:justify-end ios:rounded-control ios:bg-transparent ios:px-none ios:text-end ios:text-native-row-subtitle ios:leading-native-row-subtitle ios:tracking-native-row-subtitle ios:text-muted ios:min-inline-native-target",
          !isCrowded && !isIos && "min-inline-sheet-choice",
        ]}
        {...triggerProps}
      >
        <span
          class={["min-inline-none", isOneLine ? "truncate" : "wrap-anywhere"]}
        >
          {chosenLabel}
        </span><Icon
          name={isIos ? "chevron-right" : "arrow-drop-down"}
          size={isIos ? CHEVRON_SIZE : SHEET_ROW_ICON_SIZE}
          class="shrink-0 ios:rtl:-scale-x-100 android:duration-morph android:ease-emphasized android:group-aria-expanded/sheet-choice:rotate-180 android:motion-navigation:transition-transform"
        />
      </SelectPrimitive.Trigger>
      {@render actions?.()}
    </div>
    <SelectMenu
      {choices}
      aria-labelledby={labelId}
      align="end"
      optionClass="ios:min-block-native-target"
      class="min-inline-(--bits-select-anchor-width) max-medium:border max-medium:border-border"
    />
  </SelectPrimitive.Root>
</div>
{#if note !== undefined}
  <p id={noteId} class={SHEET_ROW_NOTE}>{note}</p>
{/if}
