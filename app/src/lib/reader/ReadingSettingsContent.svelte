<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { type Snippet, tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { TabsContent } from "#lib/components/ui/tabs/index.ts";

  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import DependentSettings from "#lib/settings/DependentSettings.svelte";

  import type { ReaderOrientation } from "./reader-orientation.svelte.ts";

  import ApplyToChoice from "./ApplyToChoice.svelte";
  import AutoScrollSpeedSetting from "./AutoScrollSpeedSetting.svelte";
  import CropBordersSwitch from "./CropBordersSwitch.svelte";
  import KeepScreenOnSwitch from "./KeepScreenOnSwitch.svelte";
  import PageFitSelect from "./PageFitSelect.svelte";
  import LightSliders from "./LightSliders.svelte";
  import type { ProgressLock } from "./progress-lock.ts";
  import type { SeriesReadingDirection } from "./reading-direction.svelte.ts";
  import { readerIconSize } from "./reader-bar.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { readingSettingsContentLook } from "./reading-settings-content-look.ts";
  import PageFilterSelect from "./PageFilterSelect.svelte";
  import { readingPresets } from "./reading-presets.svelte.ts";
  import ReadingPresetRow from "./ReadingPresetRow.svelte";
  import SaveReadingPreset from "./SaveReadingPreset.svelte";
  import PageTurnSpeedSelect from "./PageTurnSpeedSelect.svelte";
  import ReaderOrientationChoice from "./ReaderOrientationChoice.svelte";
  import ReadingModeSelect from "./ReadingModeSelect.svelte";
  import type { ReadingSettingsTab } from "./reading-settings-tabs.ts";
  import ReadingSession from "./ReadingSession.svelte";
  import type { SessionTimer } from "./session-timer.svelte.ts";
  import {
    type AutoScrollChoice,
    type PageFit,
    type PageLayout,
    type ReaderBackground,
    type ReaderControlsLook,
    type ReaderLight,
    type ReaderSettings,
    type TapToScroll,
  } from "./reader-settings.svelte.ts";
  import SettingChoice from "./SettingChoice.svelte";
  import { SHEET_ROW_ICON_SIZE } from "./sheet-row-look.ts";
  import SheetBackgroundRow from "./SheetBackgroundRow.svelte";
  import SheetSwitchRow from "./SheetSwitchRow.svelte";
  import ShowPageCountSwitch from "./ShowPageCountSwitch.svelte";
  import SkipUpNextSwitch from "./SkipUpNextSwitch.svelte";
  import { getSmartFeatures } from "./smart-features.svelte.ts";
  import SmartFeaturesSection from "./SmartFeaturesSection.svelte";
  import TapZoneSettings from "./TapZoneSettings.svelte";
  import VolumeKeysSwitch from "./VolumeKeysSwitch.svelte";

  let {
    tab,
    orientation,
    settings,
    bookmarksPane,
    reading,
    seriesTitle,
    onRotate,
    canUseMyPace,
    timer,
    progressLock,
  }: {
    tab?: ReadingSettingsTab | undefined;
    orientation?: ReaderOrientation | undefined;
    settings: ReaderSettings;
    bookmarksPane?:
      | {
          readonly content: Snippet;
          readonly isShown: boolean;
          readonly toggle: () => void;
        }
      | undefined;
    reading: SeriesReadingDirection;
    seriesTitle: string;
    onRotate?: (() => void) | undefined;
    canUseMyPace: boolean;
    timer: SessionTimer;
    progressLock?: ProgressLock | undefined;
  } = $props();

  const autoScrollChoice = $derived(
    canUseMyPace ? settings.look.autoScrollSpeed : "set",
  );

  const isStrip = $derived(reading.keptMode === "longStrip");
  const isTryingPreset = $derived(settings.isTryingPreset);
  const presets = readingPresets();
  const presetTarget = $derived({ settings, reading });
  let isSavingPreset = $state(false);
  let presetRow: { focus: () => void } | undefined = $state();
  const features = getSmartFeatures();
  const id = $props.id();
  const look = $derived(settings.look);
  const chrome = getReaderChrome();
  const content = $derived(
    readingSettingsContentLook(chrome.platform, chrome.width),
  );
  const control = $derived(content.control);
  const switchRow = $derived(content.switchRow);
  const pageNumber = new Intl.NumberFormat(getLocale());
  const lockNote = $derived(
    progressLock?.savedPage === undefined
      ? m.reader_lock_progress_help()
      : m.reader_lock_progress_saved({
          page: pageNumber.format(progressLock.savedPage + 1),
        }),
  );

  function changeBackground(background: ReaderBackground): void {
    settings.change("background", background);
  }

  function closeSavingPreset(): void {
    isSavingPreset = false;
    void tick().then(() => presetRow?.focus());
  }
</script>

{#snippet rotateRow()}
  {#if onRotate !== undefined}
    <button
      type="button"
      class={[
        switchRow.row,
        control !== "rows" && "touch:min-block-native-target",
      ]}
      onclick={onRotate}
    >
      <span class={[switchRow.words, switchRow.label, "wrap-anywhere"]}>
        {m.reader_rotate_page()}
      </span>
      <RotateCcw
        class="shrink-0 -scale-x-100"
        size={control === "rows"
          ? SHEET_ROW_ICON_SIZE
          : readerIconSize(chrome.platform)}
        aria-hidden="true"
      />
    </button>
  {/if}
{/snippet}

{#snippet section(name: string, title: string, rows: Snippet)}
  <section
    data-slot="setting-row"
    aria-labelledby="{id}-{name}"
    class={content.section}
  >
    <h3 id="{id}-{name}" class={content.heading}>{title}</h3>
    <div class={content.group}>
      {@render rows()}
    </div>
  </section>
{/snippet}

{#snippet presetChoice()}
  <ReadingPresetRow
    bind:this={presetRow}
    {presets}
    target={presetTarget}
    {control}
    onSave={() => {
      isSavingPreset = true;
    }}
  />
{/snippet}

{#snippet presetForm()}
  <div class={content.form}>
    <SaveReadingPreset
      {presets}
      target={presetTarget}
      {control}
      onClose={closeSavingPreset}
    />
  </div>
{/snippet}

{#snippet applyToRow()}
  <ApplyToChoice
    {settings}
    {seriesTitle}
    {control}
    helper={isStrip ? content.helper : content.pagedNote}
  />
{/snippet}

{#snippet modeRow()}
  <ReadingModeSelect
    {reading}
    field={isStrip ? content.stripModeField : content.modeField}
  />
{/snippet}

{#snippet filterRows()}
  <PageFilterSelect {settings} {control} />
  {@render rotateRow()}
{/snippet}

{#snippet cropRow()}
  <CropBordersSwitch {settings} look={switchRow} />
{/snippet}

{#snippet pageCountRow()}
  <ShowPageCountSwitch {settings} look={switchRow} />
{/snippet}

{#snippet orientationRow()}
  {#if orientation !== undefined}
    <ReaderOrientationChoice
      {orientation}
      control={control === "rows" ? "rows" : "pills"}
    />
  {/if}
{/snippet}

{#snippet keepScreenOnRow()}
  <KeepScreenOnSwitch {settings} look={switchRow} />
{/snippet}

{#snippet screenRows()}
  {@render orientationRow()}
  {@render keepScreenOnRow()}
{/snippet}

{#snippet backgroundRow()}
  {#if control === "rows"}
    <SheetBackgroundRow
      background={look.background}
      onChoose={changeBackground}
    />
  {:else}
    <SettingChoice
      {control}
      label={m.reader_background()}
      choices={[
        { value: "black", label: m.reader_background_black() },
        { value: "grey", label: m.reader_background_grey() },
        { value: "white", label: m.reader_background_white() },
      ]}
      chosen={look.background}
      onChoose={changeBackground}
    />
  {/if}
{/snippet}

{#snippet pagedChoices()}
  {@render applyToRow()}
  {@render modeRow()}
  <SettingChoice
    {control}
    label={m.reader_layout()}
    choices={[
      { value: "automatic", label: m.reader_layout_automatic() },
      {
        value: "one",
        label: m.reader_layout_one(),
        phoneLabel: m.reader_layout_one_page(),
      },
      {
        value: "two",
        label: m.reader_layout_two(),
        phoneLabel: m.reader_layout_two_pages(),
      },
    ]}
    chosen={look.layout}
    onChoose={(layout: PageLayout) => {
      settings.change("layout", layout);
    }}
  />
  <PageFitSelect
    {control}
    fit={look.fit}
    noteClass={content.pagedNote}
    onFit={(fit: PageFit) => {
      settings.change("fit", fit);
    }}
  />
  {@render filterRows()}
  {@render backgroundRow()}
{/snippet}

{#snippet controlsLookRow()}
  <SettingChoice
    {control}
    label={m.reader_controls()}
    choices={[
      { value: "dark", label: m.reader_controls_dark() },
      { value: "matchApp", label: m.reader_controls_match() },
    ]}
    chosen={look.controls}
    onChoose={(controls: ReaderControlsLook) => {
      settings.change("controls", controls);
    }}
  />
{/snippet}

{#snippet turningRows()}
  <TapZoneSettings {settings} {control} group="reader" isDivided />
  <PageTurnSpeedSelect
    {settings}
    {control}
    helper={content.helper}
    direction={reading.direction}
  />
{/snippet}

{#snippet volumeKeysRow()}
  <VolumeKeysSwitch {settings} look={switchRow} />
{/snippet}

{#snippet lightSwitch()}
  <SheetSwitchRow
    label={m.reader_light()}
    isOn={look.light.isOn}
    look={switchRow}
    onToggle={(isOn: boolean) => {
      settings.change("light", { ...look.light, isOn });
    }}
  />
{/snippet}

{#snippet pagedLightRows()}
  <LightSliders
    layout={content.sliders}
    light={look.light}
    onChange={(light: ReaderLight) => {
      settings.change("light", light);
    }}
  />
{/snippet}

{#snippet pagedLight()}
  <fieldset data-slot="setting-row" class={content.section}>
    <legend class="contents">
      <span class={content.heading}>{m.reader_light_title()}</span>
    </legend>
    {#if chrome.isOnAndroidTablet}
      {@render lightSwitch()}
    {/if}
    {#if content.lightCard === ""}
      {@render pagedLightRows()}
    {:else}
      <div class={content.lightCard}>
        {@render pagedLightRows()}
      </div>
    {/if}
  </fieldset>
{/snippet}

{#snippet smartFeatures()}
  <SmartFeaturesSection
    heading="h3"
    size={content.smartFeaturesSize}
    class={content.smartFeatures}
  />
{/snippet}

{#snippet tapToScrollRow()}
  <SettingChoice
    {control}
    isInline
    label={m.reader_tap_to_scroll()}
    choices={[
      {
        value: "topAndBottom",
        label: m.reader_tap_to_scroll_both(),
      },
      { value: "off", label: m.reader_tap_zones_off() },
    ]}
    chosen={look.tapToScroll}
    onChoose={(tapToScroll: TapToScroll) => {
      settings.change("tapToScroll", tapToScroll);
    }}
  >
    <p class={["col-span-full", content.helper]}>
      {m.reader_tap_to_scroll_help()}
    </p>
  </SettingChoice>
{/snippet}

{#snippet stripLight()}
  {#if chrome.platform === "android"}
    {@render lightSwitch()}
  {/if}
  <LightSliders
    layout={content.sliders}
    showsWarmth={chrome.platform === "android"}
    light={look.light}
    onChange={(light: ReaderLight) => {
      settings.change("light", light);
    }}
  />
{/snippet}

{#snippet autoScrollRows()}
  <SettingChoice
    control={content.autoScrollControl}
    isInline
    label={m.reader_auto_scroll_speed()}
    choices={[
      {
        value: "myPace",
        label: m.reader_auto_scroll_my_pace(),
        disabled: !canUseMyPace,
      },
      { value: "set", label: m.reader_auto_scroll_set_speed() },
    ]}
    chosen={autoScrollChoice}
    onChoose={(choice: AutoScrollChoice) => {
      settings.change("autoScrollSpeed", choice);
    }}
  >
    <p class={["col-span-full", content.helper]}>
      {m.reader_auto_scroll_help()}
    </p>
  </SettingChoice>
  <DependentSettings
    group="reader"
    isDivided
    isShown={autoScrollChoice === "set"}
  >
    <AutoScrollSpeedSetting
      {settings}
      {seriesTitle}
      control={content.autoScrollControl}
      sliders={content.sliders}
      helper={content.helper}
    />
  </DependentSettings>
  <SheetSwitchRow
    label={m.reader_pause_at_end()}
    isOn={look.pausesAtEnd}
    look={switchRow}
    onToggle={(isOn: boolean) => {
      settings.change("pausesAtEnd", isOn);
    }}
  />
{/snippet}

{#snippet endOfBookRows()}
  {#if isStrip}
    <SheetSwitchRow
      label={m.reader_book_summary()}
      line={m.reader_book_summary_help()}
      isOn={features.showsBookSummary}
      look={switchRow}
      onToggle={(isOn: boolean) => {
        features.turn("showsBookSummary", isOn);
      }}
    />
  {/if}
  <SkipUpNextSwitch look={switchRow} />
{/snippet}

{#snippet lockRow()}
  {#if progressLock !== undefined}
    <SheetSwitchRow
      label={m.reader_lock_progress()}
      line={content.isOneRun ? undefined : m.reader_lock_progress_help()}
      note={content.isOneRun ? lockNote : undefined}
      isOn={progressLock.savedPage !== undefined}
      onToggle={progressLock.onToggle}
      look={switchRow}
    />
  {/if}
{/snippet}

{#snippet stripReadingRows()}
  {@render applyToRow()}
  {@render modeRow()}
  {@render tapToScrollRow()}
{/snippet}

{#snippet stripScreenRows()}
  {@render filterRows()}
  {@render cropRow()}
  {@render screenRows()}
  {@render pageCountRow()}
  {@render stripLight()}
{/snippet}

{#snippet pagedScreenRows()}
  {@render screenRows()}
  {@render cropRow()}
  {@render pageCountRow()}
  {@render volumeKeysRow()}
{/snippet}

{#snippet everyRow()}
  <div class={content.group}>
    {#if isStrip}
      {@render section("reading", m.reader_reading_title(), stripReadingRows)}
      {@render section("screen", m.reader_screen_title(), stripScreenRows)}
      {@render section("auto", m.reader_auto_scroll(), autoScrollRows)}
      {@render section("end", m.reader_end_of_book(), endOfBookRows)}
    {:else}
      {@render pagedChoices()}
      {@render controlsLookRow()}
      {@render section("pages", m.reader_pages_title(), turningRows)}
      {@render pagedLight()}
      {@render section("screen", m.reader_screen_title(), pagedScreenRows)}
      {@render section("end", m.reader_end_of_book(), endOfBookRows)}
      {@render smartFeatures()}
    {/if}
  </div>
  {@render lockRow()}
  <ReadingSession {timer} {control} heading={content.heading} />
{/snippet}

{#snippet heldWhileTryingPreset(rows: Snippet)}
  <div inert={isTryingPreset} class={[isTryingPreset && "opacity-50"]}>
    {@render rows()}
  </div>
{/snippet}

{#snippet pagedPageRows()}
  <div class="flex flex-col">
    {@render pagedChoices()}
    {@render cropRow()}
    {@render pageCountRow()}
  </div>
{/snippet}

{#snippet pagedPageSections()}
  <div class={content.stack}>
    {@render pagedLight()}
    {@render smartFeatures()}
  </div>
{/snippet}

{#snippet stripPageSections()}
  <div class={content.stack}>
    {@render section("reading", m.reader_reading_title(), stripModeRows)}
    {@render section("screen", m.reader_screen_title(), stripPageScreenRows)}
  </div>
{/snippet}

{#snippet stripModeRows()}
  {@render applyToRow()}
  {@render modeRow()}
{/snippet}

{#snippet stripPageScreenRows()}
  {@render filterRows()}
  {@render cropRow()}
  {@render pageCountRow()}
  {@render stripLight()}
{/snippet}

{#snippet pageRows()}
  <div class={content.stack}>
    <div class={content.group}>
      {@render presetChoice()}
      {#if !isStrip}
        {@render heldWhileTryingPreset(pagedPageRows)}
      {/if}
    </div>
    {@render heldWhileTryingPreset(
      isStrip ? stripPageSections : pagedPageSections,
    )}
  </div>
{/snippet}

{#snippet pagedTurningRows()}
  {@render turningRows()}
  {@render volumeKeysRow()}
{/snippet}

{#snippet pagedControlsInOneRun()}
  {@render applyToRow()}
  {@render orientationRow()}
  {@render controlsLookRow()}
  {@render pagedTurningRows()}
  {@render keepScreenOnRow()}
{/snippet}

{#snippet controlsInSections()}
  <div class={content.group}>
    {@render applyToRow()}
    {#if isStrip}
      {@render tapToScrollRow()}
    {:else}
      {@render controlsLookRow()}
    {/if}
  </div>
  {#if isStrip}
    {@render section("auto", m.reader_auto_scroll(), autoScrollRows)}
  {:else}
    {@render section("pages", m.reader_pages_title(), pagedTurningRows)}
  {/if}
  {@render section("screen", m.reader_screen_title(), screenRows)}
{/snippet}

{#snippet controlsRows()}
  <div class={content.stack}>
    {#if content.isOneRun && !isStrip}
      {@render pagedControlsInOneRun()}
    {:else}
      {@render controlsInSections()}
    {/if}
  </div>
{/snippet}

{#snippet sessionRows()}
  {#if content.isOneRun}
    <div class={content.group}>
      {@render lockRow()}
    </div>
  {/if}
  <div class={content.stack}>
    <div class={content.firstSession}>
      <ReadingSession {timer} {control} heading="sr-only" />
    </div>
    {#if !content.isOneRun && progressLock !== undefined}
      <div class={content.group}>
        {@render lockRow()}
      </div>
    {/if}
    {@render section("end", m.reader_end_of_book(), endOfBookRows)}
  </div>
{/snippet}

{#snippet presetAnd(rows: Snippet)}
  <div class={content.group}>
    {@render presetChoice()}
    {@render heldWhileTryingPreset(rows)}
  </div>
{/snippet}

{#snippet panels()}
  <TabsContent value="page" tabindex={-1}>
    {#if isSavingPreset}
      {@render presetForm()}
    {:else if tab !== "notes"}
      {@render pageRows()}
    {/if}
  </TabsContent>
  <TabsContent value="controls" tabindex={-1}>
    {#if tab === "controls"}
      {@render heldWhileTryingPreset(controlsRows)}
    {/if}
  </TabsContent>
  <TabsContent value="session" tabindex={-1}>
    {#if tab === "session"}
      {@render heldWhileTryingPreset(sessionRows)}
    {/if}
  </TabsContent>
  {#if bookmarksPane !== undefined}
    <TabsContent value="notes" tabindex={-1}>
      {#if tab === "notes"}
        {@render bookmarksPane.content()}
      {/if}
    </TabsContent>
  {/if}
{/snippet}

{#snippet oneList()}
  {#if bookmarksPane !== undefined && !isSavingPreset}
    <Button
      type="button"
      look="quiet"
      class="mbe-lg min-block-native-target"
      aria-pressed={bookmarksPane.isShown}
      onclick={bookmarksPane.toggle}
    >
      {m.reader_bookmark_notes()}
    </Button>
  {/if}
  {#if bookmarksPane?.isShown === true}
    {@render bookmarksPane.content()}
  {:else if isSavingPreset}
    {@render presetForm()}
  {:else}
    {@render presetAnd(everyRow)}
  {/if}
{/snippet}

{#if tab === undefined}
  {@render oneList()}
{:else}
  {@render panels()}
{/if}
