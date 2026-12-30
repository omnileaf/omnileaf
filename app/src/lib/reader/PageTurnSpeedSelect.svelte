<script lang="ts">
  import { SETTING_LABEL } from "./sheet-row-look.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import PageTurnPreview from "./PageTurnPreview.svelte";
  import type { ReadingDirection } from "./reading-direction.svelte.ts";
  import { PAGE_TURN_DURATION } from "./page-flight.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import {
    PAGE_TURN_SPEEDS,
    type PageTurnStyle,
    type ReaderSettings,
  } from "./reader-settings.svelte.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import SheetChoiceRow from "./SheetChoiceRow.svelte";

  let {
    settings,
    control,
    helper,
    direction,
  }: {
    settings: ReaderSettings;
    control: SettingChoiceControl;
    helper: string;
    direction: ReadingDirection;
  } = $props();

  const id = $props.id();
  const chrome = getReaderChrome();
  const usesNativeTargets = $derived(
    chrome.platform === "ios" || chrome.platform === "android",
  );
  const targetClass = $derived(
    usesNativeTargets
      ? "min-block-native-target max-medium:min-block-native-target"
      : "",
  );
  const durationFormat = new Intl.NumberFormat(getLocale());
  const help = $derived(
    chrome.platform === "linux" ||
      (control === "rows" && chrome.platform !== "ios")
      ? m.reader_page_turn_help_short()
      : m.reader_page_turn_help(),
  );
  const labels = {
    instant: m.reader_page_turn_instant,
    fast: () =>
      m.reader_page_turn_fast({
        duration: durationFormat.format(PAGE_TURN_DURATION.fast),
      }),
    normal: () =>
      m.reader_page_turn_normal({
        duration: durationFormat.format(PAGE_TURN_DURATION.normal),
      }),
    slow: () =>
      m.reader_page_turn_slow({
        duration: durationFormat.format(PAGE_TURN_DURATION.slow),
      }),
    slide: m.reader_page_turn_slide,
  } satisfies Record<PageTurnStyle, () => string>;

  const chosen = $derived(settings.look.pageTurn);
  const speeds: readonly PageTurnStyle[] = $derived(
    chosen === "slide" ? [...PAGE_TURN_SPEEDS, chosen] : PAGE_TURN_SPEEDS,
  );
  const choices = $derived(
    speeds.map((value) => ({ value, label: labels[value]() })),
  );
  const select = $derived({
    id,
    "aria-describedby": `${id}-note`,
    value: chosen,
    choices,
    onChoose: (speed: PageTurnStyle) => {
      settings.change("pageTurn", speed);
    },
  });
</script>

{#if control === "rows"}
  <SheetChoiceRow {...select} label={m.reader_page_turn()} />
  <PageTurnPreview speed={chosen} {direction} isRow />
  <p id="{id}-note" class={helper}>{help}</p>
{:else}
  <div
    data-slot="setting-row"
    class="grid grid-cols-setting-grid items-center gap-x-md gap-y-sm py-setting-grid-pad min-block-setting-grid-row"
  >
    <label id="{id}-label" for={id} class={SETTING_LABEL}>
      {m.reader_page_turn()}
    </label>
    <NativeSelect
      {...select}
      aria-labelledby="{id}-label"
      class="inline-setting-control max-inline-full"
      fieldClass={targetClass}
      optionClass={targetClass}
      usesAppMenu
    />
    <PageTurnPreview speed={chosen} {direction} />
    <p id="{id}-note" class={["col-span-full", helper]}>
      {help}
    </p>
  </div>
{/if}
