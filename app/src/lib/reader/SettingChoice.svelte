<script lang="ts" generics="Choice extends string">
  import { SETTING_LABEL, IOS_SHEET_NOTE } from "./sheet-row-look.ts";
  import type { Snippet } from "svelte";

  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";

  import {
    ToggleGroup,
    ToggleGroupItem,
  } from "#lib/components/ui/toggle-group/index.ts";
  import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";

  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import SheetChoiceRow from "./SheetChoiceRow.svelte";
  import SheetSegmentsRow from "./SheetSegmentsRow.svelte";

  interface ChoiceOption<Value> {
    readonly value: Value;
    readonly label: string;
    readonly phoneLabel?: string;
    readonly disabled?: boolean;
  }

  let {
    label,
    hint,
    explanation,
    note,
    noteClass,
    choices,
    chosen,
    isStacked = false,
    isInline = false,
    control = "toggle",
    onChoose,
    children,
    class: className,
  }: {
    label: string;
    hint?: string;
    /** Says more about the setting while a pointer rests on its label, and always to screen readers. */
    explanation?: string;
    note?: string | undefined;
    noteClass?: string;
    choices: readonly ChoiceOption<Choice>[];
    chosen: Choice;
    isStacked?: boolean;
    isInline?: boolean;
    control?: SettingChoiceControl;
    onChoose: (choice: Choice) => void;
    children?: Snippet;
    class?: string | undefined;
  } = $props();

  const id = $props.id();
  const noteId = `${id}-note`;
  const explanationId = `${id}-explanation`;
  const describedBy = $derived(
    [note !== undefined && noteId, explanation !== undefined && explanationId]
      .filter((part) => part !== false)
      .join(" ") || undefined,
  );
  const isPills = $derived(control === "pills");
  const values = $derived(choices.map((choice) => choice.value));
  const labels = $derived(
    Object.fromEntries(
      choices.map((choice) => [
        choice.value,
        () => choice.phoneLabel ?? choice.label,
      ]),
    ) as Record<Choice, () => string>,
  );
  const ios = new IosPhone();
  const textScale = new TextScale();
  const isBeside = $derived(
    (hint !== undefined || isInline) && !(ios.isOn && textScale.isLarge),
  );
  const labelType = $derived(
    isPills && hint === undefined && !ios.isOn
      ? FILTER_SETTING_LABEL_TYPE
      : SETTING_LABEL,
  );
  const rowChoices = $derived(
    choices.map(({ value, label, phoneLabel, disabled = false }) => ({
      value,
      label: phoneLabel ?? label,
      disabled,
    })),
  );
  const disabledValues = $derived(
    choices.filter((choice) => choice.disabled).map((choice) => choice.value),
  );
</script>

{#snippet settingRow()}
  <div
    data-slot="setting-row"
    class={[
      "flex flex-col gap-sm py-setting-grid-pad",
      !isPills &&
        isBeside &&
        "grid grid-cols-setting-grid items-center gap-x-md min-block-setting-grid-row",
      !isStacked &&
        !isPills &&
        "expanded:grid expanded:grid-cols-setting-grid expanded:items-center expanded:gap-x-md expanded:min-block-setting-grid-row",
      className,
    ]}
  >
    {#if explanation !== undefined}
      <Tooltip label={explanation} align="start">
        {#snippet child({ props })}
          <p
            {...props}
            {id}
            tabindex="-1"
            class={["justify-self-start", labelType]}
          >
            {label}
          </p>
        {/snippet}
      </Tooltip>
      <p id={explanationId} hidden>{explanation}</p>
    {:else if hint === undefined}
      <p {id} class={labelType}>{label}</p>
    {:else}
      <div class="flex flex-col gap-2xs">
        <p {id} class={labelType}>{label}</p>
        <p class="text-detail text-muted {IOS_SHEET_NOTE}">{hint}</p>
      </div>
    {/if}
    {#if isPills}
      <SegmentedControl
        options={values}
        {labels}
        {chosen}
        disabledOptions={disabledValues}
        labelledBy={id}
        {describedBy}
        isFullWidth
        {onChoose}
      />
    {:else}
      <ToggleGroup
        aria-labelledby={id}
        aria-describedby={describedBy}
        class={[
          !isBeside && "inline-full",
          isInline && isBeside && "inline-setting-control",
          !isStacked && "expanded:inline-setting-control",
        ]}
        bind:value={
          () => chosen,
          (value: string) => {
            const choice = choices.find(
              (candidate) => candidate.value === value,
            );
            if (choice !== undefined) {
              onChoose(choice.value);
            }
          }
        }
      >
        {#each choices as choice (choice.value)}
          <ToggleGroupItem
            value={choice.value}
            disabled={choice.disabled}
            data-label={choice.phoneLabel === undefined
              ? choice.label
              : undefined}
            class="grow text-center whitespace-normal linux:px-sm"
          >
            {#if choice.phoneLabel === undefined}
              {choice.label}
            {:else}
              <span
                data-label={choice.phoneLabel}
                class="room-for-semibold-label items-center expanded:hidden"
              >
                {choice.phoneLabel}
              </span>
              <span
                data-label={choice.label}
                class="hidden items-center expanded:room-for-semibold-label"
              >
                {choice.label}
              </span>
            {/if}
          </ToggleGroupItem>
        {/each}
      </ToggleGroup>
    {/if}
    {@render children?.()}
    {#if note !== undefined}
      <p id={noteId} class={noteClass}>{note}</p>
    {/if}
  </div>
{/snippet}

{#if control === "rows"}
  <SheetChoiceRow
    {label}
    {note}
    choices={rowChoices}
    value={chosen}
    {onChoose}
  />
  {@render children?.()}
{:else if control === "segments"}
  <SheetSegmentsRow {label} choices={rowChoices} value={chosen} {onChoose} />
  {@render children?.()}
{:else}
  {@render settingRow()}
{/if}
