<script lang="ts">
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { pageFitChoices } from "./page-fit-choices.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { PageFit } from "./reader-settings.svelte.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";

  let {
    fit,
    control,
    noteClass,
    onFit,
  }: {
    fit: PageFit;
    control: SettingChoiceControl;
    noteClass: string;
    onFit: (fit: PageFit) => void;
  } = $props();

  const id = $props.id();
  const chrome = getReaderChrome();
  const choices = $derived(pageFitChoices());
  const target = $derived(
    chrome.platform === "android" || chrome.platform === "ios"
      ? "min-block-native-target max-medium:min-block-native-target"
      : "",
  );
</script>

<div
  data-slot="setting-row"
  class={[
    "flex flex-col gap-sm py-setting-grid-pad",
    control !== "pills" &&
      "expanded:grid expanded:grid-cols-setting-grid expanded:items-center expanded:gap-x-md expanded:min-block-setting-grid-row",
  ]}
>
  <label
    id="{id}-label"
    for={id}
    class={control === "pills"
      ? FILTER_SETTING_LABEL_TYPE
      : "text-small font-medium"}
  >
    {m.reader_fit()}
  </label>
  <NativeSelect
    {id}
    aria-labelledby="{id}-label"
    class="max-inline-full expanded:inline-setting-control"
    fieldClass={target}
    optionClass={target}
    usesAppMenu
    value={fit}
    {choices}
    onChoose={onFit}
  />
  <p class={[noteClass, "expanded:hidden"]}>{m.reader_fit_zoom_hint()}</p>
</div>
