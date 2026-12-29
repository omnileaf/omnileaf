<script lang="ts" generics="Option extends string">
  import { Check } from "@lucide/svelte";

  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import {
    RadioGroup,
    RadioGroupItem,
  } from "#lib/components/ui/radio-group/index.ts";
  import { PLATED_LIST } from "#lib/page/plates.ts";

  import {
    IOS_PRESSED_ROW,
    IOS_ROW,
    IOS_TWO_LINE_ROW,
  } from "./ios-group-look.ts";

  const CHECK_SIZE = 22;
  const CHECK_STROKE = 2.4;

  let {
    options,
    labels,
    hints = {},
    chosen,
    onChoose,
    label,
    labelledBy,
  }: {
    options: readonly Option[];
    labels: Readonly<Record<Option, string>>;
    hints?: Partial<Record<Option, string>> | undefined;
    chosen: Option;
    onChoose: (option: Option) => void;
    label?: string | undefined;
    labelledBy?: string | undefined;
  } = $props();

  const id = $props.id();
</script>

<RadioGroup
  {options}
  {chosen}
  {onChoose}
  aria-label={label}
  aria-labelledby={labelledBy}
  class={["flex flex-col rounded-list", PLATED_LIST]}
>
  {#each options as option (option)}
    {const isChosen = $derived(chosen === option)}
    {const hint = $derived(hints[option])}
    <RadioGroupItem
      value={option}
      aria-labelledby="{id}-{option}-label"
      aria-describedby={hint === undefined ? undefined : `${id}-${option}`}
      class={[
        "flex items-center gap-md py-xs ps-lg pe-list-row text-start transition-control inline-full min-block-phone-row hover:bg-hover focus-visible:-outline-offset-2 active:bg-pressed",
        isChosen ? "font-semibold" : "font-medium",
        IOS_ROW,
        IOS_PRESSED_ROW,
        hint !== undefined && IOS_TWO_LINE_ROW,
        IOS_ROW_TITLE_TYPE,
      ]}
    >
      <span
        class="flex flex-1 flex-col gap-2xs wrap-anywhere min-inline-none ios-grouped:gap-none"
      >
        <span id="{id}-{option}-label">{labels[option]}</span>
        {#if hint !== undefined}
          <span
            id="{id}-{option}"
            class={[
              "text-detail font-regular text-muted",
              IOS_ROW_SUBTITLE_TYPE,
            ]}
          >
            {hint}
          </span>
        {/if}
      </span>
      {#if isChosen}
        <Check
          size={CHECK_SIZE}
          strokeWidth={CHECK_STROKE}
          class="shrink-0 text-accent"
        />
      {/if}
    </RadioGroupItem>
  {/each}
</RadioGroup>
