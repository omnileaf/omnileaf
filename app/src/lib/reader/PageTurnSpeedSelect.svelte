<script lang="ts">
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { PAGE_TURN_DURATION } from "./page-flight.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import {
    PAGE_TURN_SPEEDS,
    type PageTurnStyle,
    type ReaderSettings,
  } from "./reader-settings.svelte.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";

  let {
    settings,
    control,
    helper,
  }: {
    settings: ReaderSettings;
    control: SettingChoiceControl;
    helper: string;
  } = $props();

  const id = $props.id();
  const chrome = getReaderChrome();
  const labels = {
    instant: m.reader_page_turn_instant,
    fast: () => m.reader_page_turn_fast({ duration: PAGE_TURN_DURATION.fast }),
    normal: () =>
      m.reader_page_turn_normal({ duration: PAGE_TURN_DURATION.normal }),
    slow: () => m.reader_page_turn_slow({ duration: PAGE_TURN_DURATION.slow }),
    slide: m.reader_page_turn_slide,
  } satisfies Record<PageTurnStyle, () => string>;

  const chosen = $derived(settings.look.pageTurn);
  const speeds: readonly PageTurnStyle[] = $derived(
    chosen === "slide" ? [...PAGE_TURN_SPEEDS, chosen] : PAGE_TURN_SPEEDS,
  );
  const choices = $derived(
    speeds.map((value) => ({ value, label: labels[value]() })),
  );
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
    {m.reader_page_turn()}
  </label>
  <NativeSelect
    {id}
    aria-labelledby="{id}-label"
    aria-describedby="{id}-note"
    class="inline-setting-control max-inline-full"
    fieldClass="max-medium:min-block-native-menu-item"
    usesAppMenu
    value={chosen}
    {choices}
    onChoose={(speed) => {
      settings.change("pageTurn", speed);
    }}
  />
  <p id="{id}-note" class={["col-span-full", helper]}>
    {chrome.platform === "linux"
      ? m.reader_page_turn_help_short()
      : m.reader_page_turn_help()}
  </p>
</div>
