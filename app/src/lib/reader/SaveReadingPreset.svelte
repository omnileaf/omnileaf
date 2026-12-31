<script lang="ts">
  import { SETTING_LABEL } from "./sheet-row-look.ts";
  import { onMount } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { STACKS_CONFIRM_ON_TOP } from "#lib/components/ui/dialog/alert-look.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import {
    BUILT_IN_PRESET_IDS,
    PRESET_NAME_LIMIT,
    type PresetTarget,
    type ReadingPresets,
    shownPreset,
  } from "./reading-presets.svelte.ts";
  import { BUILT_IN_PRESET_NAMES } from "./reader-names.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";

  let {
    presets,
    target,
    control,
    onClose,
  }: {
    presets: ReadingPresets;
    target: PresetTarget;
    control: SettingChoiceControl;
    onClose: () => void;
  } = $props();

  const PROBLEMS = {
    blank: m.reader_preset_blank,
    taken: m.reader_preset_taken,
  } as const;
  const id = $props.id();
  const isInSheet = $derived(control === "rows");
  const screenshotMode = getScreenshotMode();
  let input: HTMLInputElement | null = $state(null);
  let typed = $state("");
  let problem: keyof typeof PROBLEMS | undefined = $state();

  onMount(focusName);

  $effect(() => {
    if (screenshotMode.isOn) {
      onClose();
    }
  });

  function focusName(): void {
    input?.focus();
  }

  function save(event: SubmitEvent): void {
    event.preventDefault();
    problem = presets.nameProblem(typed, [
      m.reader_preset_custom(),
      ...BUILT_IN_PRESET_IDS.map((preset) => BUILT_IN_PRESET_NAMES[preset]()),
    ]);
    if (problem !== undefined) {
      focusName();
      return;
    }
    presets.save(typed, shownPreset(target));
    presets.pick(`saved:${typed.trim()}`);
    onClose();
  }
</script>

<form
  class="flex flex-col gap-md"
  aria-labelledby="{id}-title"
  data-report-capture-refuses="editing"
  onsubmit={save}
>
  <h3 id="{id}-title" class="text-label font-semibold">
    {m.reader_preset_save()}
  </h3>
  <p class="text-caption text-muted">{m.reader_preset_includes()}</p>
  <div class="flex flex-col gap-xs">
    <label for={id} class={SETTING_LABEL}>
      {m.reader_preset_name()}
    </label>
    <Input
      bind:ref={input}
      {id}
      type="text"
      autocomplete="off"
      maxlength={PRESET_NAME_LIMIT}
      value={typed}
      aria-invalid={problem !== undefined}
      aria-describedby="{id}-problem"
      class="flex-none rounded-shadcn-control border border-field bg-input-fill px-md py-sm text-body min-block-native-target focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-danger"
      oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
        typed = event.currentTarget.value;
        problem = undefined;
      }}
    />
    <p
      id="{id}-problem"
      role="alert"
      class="text-small text-danger empty:sr-only"
    >
      {problem === undefined ? "" : PROBLEMS[problem]()}
    </p>
  </div>
  <div class={["flex flex-wrap justify-end gap-sm", STACKS_CONFIRM_ON_TOP]}>
    <Button
      type="button"
      variant={isInSheet ? "plain" : "secondary"}
      class="min-block-native-target"
      onclick={onClose}
    >
      {m.library_cancel()}
    </Button>
    <Button
      type="submit"
      variant="primary"
      class={["min-block-native-target", isInSheet && "flex-1"]}
    >
      {m.reader_preset_save()}
    </Button>
  </div>
</form>
