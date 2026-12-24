<script lang="ts">
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { OutlinedSelect } from "#lib/components/ui/outlined-field/index.ts";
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
  import { SHEET_SELECT, SHEET_SELECT_ROW } from "./sheet-select-look.ts";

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
  const isOutlined = $derived(control === "pills");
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
      label={m.reader_page_turn()}
    />
  {:else}
    <label id="{id}-label" for={id} class="text-small font-medium">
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
  {/if}
  <PageTurnPreview speed={chosen} {direction} />
  <p id="{id}-note" class={["col-span-full", helper]}>
    {chrome.platform === "linux"
      ? m.reader_page_turn_help_short()
      : m.reader_page_turn_help()}
  </p>
</div>
