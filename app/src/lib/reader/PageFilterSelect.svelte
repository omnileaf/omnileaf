<script lang="ts">
  import { tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { OutlinedSelect } from "#lib/components/ui/outlined-field/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import {
    PAGE_FILTERS,
    type PageFilter,
    type ReaderSettings,
  } from "./reader-settings.svelte.ts";
  import { revealInSettings } from "./reveal-in-settings.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import { SHEET_SELECT, SHEET_SELECT_ROW } from "./sheet-select-look.ts";

  let {
    settings,
    control,
  }: { settings: ReaderSettings; control: SettingChoiceControl } = $props();

  const id = $props.id();
  const isOutlined = $derived(control === "pills");
  let actions = $state<HTMLDivElement>();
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

  let focusAtChoice: Element | null = null;

  function preview(filter: PageFilter): void {
    focusAtChoice = document.activeElement;
    settings.previewPageFilter(filter);
  }

  function onChoiceSettled(): void {
    void revealActions(focusAtChoice);
  }

  async function revealActions(focused: Element | null): Promise<void> {
    await tick();
    if (document.activeElement === focused) {
      revealInSettings(actions, "center");
    }
  }

  async function focusTrigger(): Promise<void> {
    await tick();
    const trigger = document.getElementById(id);
    trigger?.focus({ preventScroll: true });
    revealInSettings(trigger, "nearest");
  }

  function cancel(): void {
    settings.cancelPageFilter();
    void focusTrigger();
  }

  function apply(): void {
    settings.applyPageFilter();
    void focusTrigger();
  }

  const select = $derived({
    id,
    value: settings.visiblePageFilter,
    choices,
    onChoiceSettled,
    onChoose: preview,
  });
</script>

<div
  data-slot="setting-row"
  class={isOutlined
    ? SHEET_SELECT_ROW
    : "grid grid-cols-setting-grid items-center gap-x-md gap-y-sm py-setting-grid-pad min-block-setting-grid-row"}
>
  {#if isOutlined}
    <OutlinedSelect
      {...SHEET_SELECT}
      {...select}
      label={m.reader_page_filter()}
    />
  {:else}
    <label id="{id}-label" for={id} class="text-small font-medium">
      {m.reader_page_filter()}
    </label>
    <NativeSelect
      {...select}
      aria-labelledby="{id}-label"
      class="inline-setting-control max-inline-full"
      fieldClass={targetClass}
      optionClass={targetClass}
      usesAppMenu
    />
  {/if}
  {#if settings.hasPageFilterPreview}
    <div
      bind:this={actions}
      class="col-span-full flex scroll-mbe-xs flex-wrap justify-end gap-sm"
    >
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
