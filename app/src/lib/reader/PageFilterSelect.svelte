<script lang="ts">
  import { SETTING_LABEL } from "./sheet-row-look.ts";
  import { tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { STACKS_CONFIRM_ON_TOP } from "#lib/components/ui/dialog/alert-look.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import {
    PAGE_FILTERS,
    type PageFilter,
    type ReaderSettings,
  } from "./reader-settings.svelte.ts";
  import { revealInSettings } from "./reveal-in-settings.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import SheetChoiceRow from "./SheetChoiceRow.svelte";

  let {
    settings,
    control,
  }: { settings: ReaderSettings; control: SettingChoiceControl } = $props();

  const id = $props.id();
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

{#snippet previewActions(rowClass: string)}
  {#if settings.hasPageFilterPreview}
    <div
      bind:this={actions}
      class={[
        "flex scroll-mbe-xs flex-wrap justify-end gap-sm",
        STACKS_CONFIRM_ON_TOP,
        rowClass,
      ]}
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
{/snippet}

{#if control === "rows"}
  <SheetChoiceRow {...select} label={m.reader_page_filter()} />
  {@render previewActions("py-sm ios:px-list-row ios:pbs-none ios:pbe-md")}
{:else}
  <div
    data-slot="setting-row"
    class="grid grid-cols-setting-grid items-center gap-x-md gap-y-sm py-setting-grid-pad min-block-setting-grid-row"
  >
    <label id="{id}-label" for={id} class={SETTING_LABEL}>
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
    {@render previewActions("col-span-full")}
  </div>
{/if}
