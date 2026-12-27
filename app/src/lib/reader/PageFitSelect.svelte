<script lang="ts">
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { OutlinedSelect } from "#lib/components/ui/outlined-field/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { pageFitChoices } from "./page-fit-choices.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { PageFit } from "./reader-settings.svelte.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import { SHEET_SELECT, SHEET_SELECT_ROW } from "./sheet-select-look.ts";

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
  const isOutlined = $derived(control === "pills");
  const chrome = getReaderChrome();
  const choices = $derived(pageFitChoices());
  const target = $derived(
    chrome.platform === "android" || chrome.platform === "ios"
      ? "min-block-native-target max-medium:min-block-native-target"
      : "",
  );
  const select = $derived({ id, value: fit, choices, onChoose: onFit });
</script>

<div
  data-slot="setting-row"
  class={isOutlined
    ? SHEET_SELECT_ROW
    : "flex flex-col gap-sm py-setting-grid-pad expanded:grid expanded:grid-cols-setting-grid expanded:items-center expanded:gap-x-md expanded:min-block-setting-grid-row"}
>
  {#if isOutlined}
    <OutlinedSelect
      {...SHEET_SELECT}
      {...select}
      label={m.reader_fit_page_to()}
    />
  {:else}
    <label id="{id}-label" for={id} class="text-small font-medium">
      {m.reader_fit_page_to()}
    </label>
    <NativeSelect
      {...select}
      aria-labelledby="{id}-label"
      class="max-inline-full expanded:inline-setting-control"
      fieldClass={target}
      optionClass={target}
      usesAppMenu
    />
  {/if}
  <p class={[noteClass, "expanded:hidden"]}>{m.reader_fit_zoom_hint()}</p>
</div>
