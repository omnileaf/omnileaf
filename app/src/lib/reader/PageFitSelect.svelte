<script lang="ts">
  import { SETTING_LABEL } from "./sheet-row-look.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { pageFitChoices } from "./page-fit-choices.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { PageFit } from "./reader-settings.svelte.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import SheetChoiceRow from "./SheetChoiceRow.svelte";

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
  const select = $derived({ id, value: fit, choices, onChoose: onFit });
</script>

{#if control === "rows"}
  <SheetChoiceRow
    {...select}
    label={m.reader_fit_page_to()}
    note={m.reader_fit_zoom_hint()}
  />
{:else}
  <div
    data-slot="setting-row"
    class="flex flex-col gap-sm py-setting-grid-pad expanded:grid expanded:grid-cols-setting-grid expanded:items-center expanded:gap-x-md expanded:min-block-setting-grid-row"
  >
    <label id="{id}-label" for={id} class={SETTING_LABEL}>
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
    <p class={[noteClass, "expanded:hidden"]}>{m.reader_fit_zoom_hint()}</p>
  </div>
{/if}
