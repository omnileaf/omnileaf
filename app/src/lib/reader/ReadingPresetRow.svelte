<script lang="ts">
  import { Check, Plus, Trash, X } from "@lucide/svelte";
  import { onDestroy, tick } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { OutlinedSelect } from "#lib/components/ui/outlined-field/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import {
    applyPreset,
    BUILT_IN_PRESET_IDS,
    BUILT_IN_PRESETS,
    isPresetShown,
    leavePreset,
    type PresetTarget,
    type ReadingPreset,
    type ReadingPresets,
    shownPreset,
    tryPreset,
  } from "./reading-presets.svelte.ts";
  import { BUILT_IN_PRESET_NAMES } from "./reader-names.ts";
  import { revealInSettings } from "./reveal-in-settings.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import { SHEET_SELECT, SHEET_SELECT_ROW } from "./sheet-select-look.ts";

  interface Choice {
    readonly value: string;
    readonly label: string;
    readonly preset: ReadingPreset;
    readonly savedAs?: string;
  }

  let {
    presets,
    target,
    control,
    class: className,
    onSave,
  }: {
    presets: ReadingPresets;
    target: PresetTarget;
    control: SettingChoiceControl;
    class?: string;
    onSave: () => void;
  } = $props();

  const CUSTOM = "custom";
  const ICON_SIZE = 20;
  const TARGET = "shrink-0 min-block-native-target min-inline-native-target";
  const id = $props.id();
  const isOutlined = $derived(control === "pills");
  const screenshotMode = getScreenshotMode();
  const hidesSaved = $derived(screenshotMode.isOn);
  const choices: readonly Choice[] = $derived([
    ...(hidesSaved ? [] : presets.saved).map(({ name, preset }) => ({
      value: `saved:${name}`,
      label: name,
      preset,
      savedAs: name,
    })),
    ...BUILT_IN_PRESET_IDS.map((preset) => ({
      value: `builtIn:${preset}`,
      label: BUILT_IN_PRESET_NAMES[preset](),
      preset: BUILT_IN_PRESETS[preset],
    })),
  ]);
  let triedValue: string | undefined = $state();
  const tried = $derived(
    target.settings.isTryingPreset
      ? choices.find(({ value }) => value === triedValue)
      : undefined,
  );
  let keptValue = $state(CUSTOM);
  const kept = $derived.by(() => {
    if (target.settings.isTryingPreset) {
      return choices.find(({ value }) => value === keptValue);
    }
    const shown = shownPreset(target);
    const matching = choices.filter(({ preset }) =>
      isPresetShown(preset, shown),
    );
    return (
      matching.find(({ value }) => value === presets.picked) ?? matching[0]
    );
  });
  const selected = $derived(tried ?? kept);
  const options = $derived([
    ...(kept === undefined
      ? [{ value: CUSTOM, label: m.reader_preset_custom() }]
      : []),
    ...choices,
  ]);
  const select = $derived({
    id,
    value: selected?.value ?? CUSTOM,
    choices: options,
    onChoose: choose,
  });

  export function focus(): void {
    const picker = document.getElementById(id);
    picker?.focus({ preventScroll: true });
    revealInSettings(picker, "nearest");
  }

  async function returnToPicker(): Promise<void> {
    await tick();
    focus();
  }

  function choose(value: string): void {
    const choice = choices.find((candidate) => candidate.value === value);
    if (choice === undefined || (tried && value === keptValue)) {
      leave();
      return;
    }
    if (tried === undefined) {
      keptValue = kept?.value ?? CUSTOM;
    }
    triedValue = choice.value;
    tryPreset(target, choice.preset);
  }

  function leave(): void {
    leavePreset(target);
  }

  function apply(): void {
    if (tried === undefined) {
      return;
    }
    const { value, preset } = tried;
    applyPreset(target, preset);
    presets.pick(value);
    void returnToPicker();
  }

  function remove(name: string): void {
    leave();
    presets.delete(name);
    void returnToPicker();
  }

  $effect(() => {
    if (target.settings.isTryingPreset && tried === undefined) {
      leave();
    }
  });

  onDestroy(() => {
    leavePreset(target);
  });
</script>

<div
  data-slot="setting-row"
  class={[
    isOutlined ? SHEET_SELECT_ROW : "flex flex-col gap-sm py-setting-grid-pad",
    className,
  ]}
>
  {#if !isOutlined}
    <label id="{id}-label" for={id} class="text-small font-medium">
      {m.reader_preset()}
    </label>
  {/if}
  <div class="flex items-center gap-2xs min-block-native-target">
    {#if isOutlined}
      <OutlinedSelect
        {...SHEET_SELECT}
        {...select}
        label={m.reader_preset()}
        class="flex-1"
      />
    {:else}
      <NativeSelect
        {...select}
        aria-labelledby="{id}-label"
        class="flex-1 min-inline-none"
        fieldClass="touch:min-block-native-target"
        optionClass="touch:min-block-native-target"
        usesAppMenu
      />
    {/if}
    {#if selected?.savedAs !== undefined}
      {@const name = selected.savedAs}
      <Button
        type="button"
        look="icon"
        iconOnly
        label={m.reader_preset_delete()}
        class={[TARGET, "text-danger"]}
        onclick={() => {
          remove(name);
        }}
      >
        <Trash size={ICON_SIZE} aria-hidden="true" />
      </Button>
    {/if}
    {#if tried !== undefined}
      <Button
        type="button"
        look="icon"
        iconOnly
        label={m.reader_preset_cancel()}
        class={TARGET}
        onclick={() => {
          leave();
          void returnToPicker();
        }}
      >
        <X size={ICON_SIZE} aria-hidden="true" />
      </Button>
      <Button
        type="button"
        look="icon"
        iconOnly
        label={m.reader_preset_apply()}
        class={[TARGET, "text-accent"]}
        onclick={apply}
      >
        <Check size={ICON_SIZE} aria-hidden="true" />
      </Button>
    {:else if !hidesSaved}
      <Button
        type="button"
        look="icon"
        iconOnly
        label={m.reader_preset_save()}
        class={TARGET}
        onclick={onSave}
      >
        <Plus size={ICON_SIZE} aria-hidden="true" />
      </Button>
    {/if}
  </div>
</div>
