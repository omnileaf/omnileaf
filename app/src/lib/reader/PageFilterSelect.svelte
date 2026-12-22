<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import {
    PAGE_FILTERS,
    type PageFilter,
    type ReaderSettings,
  } from "./reader-settings.svelte.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";

  let {
    settings,
    control,
  }: { settings: ReaderSettings; control: SettingChoiceControl } = $props();

  const id = $props.id();
  const chrome = getReaderChrome();
  const targetClass = $derived(
    chrome.platform === "ios" || chrome.platform === "android"
      ? "min-block-native-target max-medium:min-block-native-target"
      : "",
  );
  const labels = {
    original: m.reader_page_filter_original,
    paper: m.reader_page_filter_paper,
    sepia: m.reader_page_filter_sepia,
    greyscale: m.reader_page_filter_greyscale,
    highContrast: m.reader_page_filter_high_contrast,
  } satisfies Record<PageFilter, () => string>;

  const choices = $derived(
    PAGE_FILTERS.map((value) => ({ value, label: labels[value]() })),
  );

  function focusTrigger(): void {
    const trigger = document.getElementById(id);
    trigger?.focus({ preventScroll: true });
    trigger?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function cancel(): void {
    settings.cancelPageFilter();
    focusTrigger();
  }

  function apply(): void {
    settings.applyPageFilter();
    focusTrigger();
  }
</script>

<div
  data-slot="setting-row"
  class="grid grid-cols-setting-grid items-center gap-x-md gap-y-sm py-setting-grid-pad min-block-setting-grid-row"
>
  <label
    id="{id}-label"
    for={id}
    class={control === "pills"
      ? FILTER_SETTING_LABEL_TYPE
      : "text-small font-medium"}
  >
    {m.reader_page_filter()}
  </label>
  <NativeSelect
    {id}
    aria-labelledby="{id}-label"
    class="inline-setting-control max-inline-full"
    fieldClass={targetClass}
    optionClass={targetClass}
    usesAppMenu
    value={settings.visiblePageFilter}
    {choices}
    onChoose={(filter: PageFilter) => {
      settings.previewPageFilter(filter);
    }}
  />
  {#if settings.hasPageFilterPreview}
    <div class="col-span-full flex flex-wrap justify-end gap-sm">
      <Button type="button" onclick={cancel} class={targetClass}>
        {m.reader_page_filter_cancel()}
      </Button>
      <Button
        type="button"
        variant="primary"
        onclick={apply}
        class={targetClass}
      >
        {m.reader_page_filter_apply()}
      </Button>
    </div>
  {/if}
</div>
