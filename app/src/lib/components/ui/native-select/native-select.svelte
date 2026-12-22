<script lang="ts" generics="Value extends string">
  import { ChevronDown } from "@lucide/svelte";
  import { Select as SelectPrimitive } from "bits-ui";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { Icon as SharedIcon } from "#lib/components/ui/icon/index.ts";
  import {
    choiceOf,
    type SelectChoice,
    type SelectName,
    SelectMenu,
  } from "#lib/components/ui/select-menu/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  const ICON_SIZE = 16;
  const ICON_CLASS =
    "pointer-events-none absolute inset-e-pill-inline text-muted";

  const FIELD =
    "flex-1 appearance-none rounded-select border border-select-edge bg-select ps-md pe-select-end text-label text-ellipsis block-panel-field min-inline-none macos:shadow-raised windows:border-be-windows-stroke-strong linux:shadow-raised";

  type FieldAttributes = SelectName & {
    readonly id?: string;
    readonly disabled?: boolean;
    readonly "aria-describedby"?: string | undefined;
    readonly [data: `data-${string}`]: unknown;
  };

  let {
    class: className,
    fieldClass,
    optionClass,
    icon,
    iconSize = ICON_SIZE,
    choices,
    value,
    placeholder,
    usesAppMenu = false,
    onChoose,
    onChoiceSettled,
    ...fieldAttributes
  }: FieldAttributes & {
    class?: ClassValue;
    fieldClass?: string;
    optionClass?: ClassValue;
    icon?: typeof ChevronDown;
    iconSize?: number;
    choices: readonly SelectChoice<Value>[];
    value: Value;
    placeholder?: string | undefined;
    usesAppMenu?: boolean;
    onChoose: (value: Value) => void;
    onChoiceSettled?: () => void;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const drawsItsOwnMenu = $derived(usesAppMenu || platform === "android");
  const drawsMaterialArrow = $derived(
    icon === undefined && phoneOf(platform, width.current) === "android",
  );
  const Glyph = $derived(icon ?? ChevronDown);
  const name: SelectName = $derived(
    fieldAttributes["aria-label"] === undefined
      ? { "aria-labelledby": fieldAttributes["aria-labelledby"] }
      : { "aria-label": fieldAttributes["aria-label"] },
  );
  const chosenLabel = $derived(choiceOf(choices, value)?.label ?? "");

  let isMenuPresent = false;
  let hasPendingChoice = false;

  function choose(picked: string): void {
    const choice = choiceOf(choices, picked);
    if (choice === undefined) {
      return;
    }
    const changed = choice.value !== value;
    onChoose(choice.value);
    if (!changed) {
      return;
    }
    if (isMenuPresent) {
      hasPendingChoice = true;
    } else {
      onChoiceSettled?.();
    }
  }

  function finishMenuChange(open: boolean): void {
    if (open) {
      return;
    }
    isMenuPresent = false;
    if (hasPendingChoice) {
      hasPendingChoice = false;
      onChoiceSettled?.();
    }
  }
</script>

<div class={cn("relative flex items-center", className)}>
  {#if drawsItsOwnMenu}
    <SelectPrimitive.Root
      type="single"
      {value}
      onValueChange={choose}
      onOpenChange={(open: boolean) => {
        if (open) {
          isMenuPresent = true;
        }
      }}
      onOpenChangeComplete={finishMenuChange}
      items={[...choices]}
    >
      <SelectPrimitive.Trigger
        {...fieldAttributes}
        class={cn(FIELD, "flex items-center text-start", fieldClass)}
      >
        {#if chosenLabel === "" && placeholder !== undefined}
          <span class="truncate text-muted">{placeholder}</span>
        {:else}
          <span class="truncate">{chosenLabel}</span>
        {/if}
      </SelectPrimitive.Trigger>
      <SelectMenu
        {choices}
        {optionClass}
        {...name}
        class="min-inline-(--bits-select-anchor-width)"
      />
    </SelectPrimitive.Root>
  {:else}
    <select
      {...fieldAttributes}
      class={cn(FIELD, fieldClass)}
      {value}
      onchange={({ currentTarget }) => {
        choose(currentTarget.value);
      }}
    >
      {#if placeholder !== undefined}
        <option value="" disabled>{placeholder}</option>
      {/if}
      {#each choices as choice (choice.value)}
        <option value={choice.value}>{choice.label}</option>
      {/each}
    </select>
  {/if}
  {#if drawsMaterialArrow}
    <SharedIcon name="arrow-drop-down" size={iconSize} class={ICON_CLASS} />
  {:else}
    <Glyph size={iconSize} aria-hidden="true" class={ICON_CLASS} />
  {/if}
</div>
