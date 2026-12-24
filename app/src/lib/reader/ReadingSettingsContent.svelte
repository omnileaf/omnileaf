<script lang="ts">
  import { RotateCcw } from "@lucide/svelte";
  import { type Snippet, tick } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";

  import { m } from "#lib/paraglide/messages.js";

  import type { ReaderOrientation } from "./reader-orientation.svelte.ts";

  import ApplyToChoice from "./ApplyToChoice.svelte";
  import AutoScrollSpeedSetting from "./AutoScrollSpeedSetting.svelte";
  import CropBordersSwitch from "./CropBordersSwitch.svelte";
  import KeepScreenOnSwitch from "./KeepScreenOnSwitch.svelte";
  import PageFitSelect from "./PageFitSelect.svelte";
  import LightSliders from "./LightSliders.svelte";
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
  import SheetSwitchRow from "./SheetSwitchRow.svelte";
  import ShowPageCountSwitch from "./ShowPageCountSwitch.svelte";
  import SkipUpNextSwitch from "./SkipUpNextSwitch.svelte";
  import { getSmartFeatures } from "./smart-features.svelte.ts";
  import SmartFeaturesSection from "./SmartFeaturesSection.svelte";
  import TapZoneSettings from "./TapZoneSettings.svelte";
  import VolumeKeysSwitch from "./VolumeKeysSwitch.svelte";

  let {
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
    progressLock?:
      | { readonly isOn: boolean; readonly onToggle: (isOn: boolean) => void }
      | undefined;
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

  function closeSavingPreset(): void {
    isSavingPreset = false;
    void tick().then(() => presetRow?.focus());
  }
</script>

{#snippet rotateRow()}
  {#if onRotate !== undefined}
    <button
      type="button"
      class={[switchRow.row, "touch:min-block-native-target"]}
      onclick={onRotate}
    >
      <span class={[switchRow.words, switchRow.label, "wrap-anywhere"]}>
        {m.reader_rotate_page()}
      </span>
      <RotateCcw
        class="shrink-0 -scale-x-100"
        size={readerIconSize(chrome.platform)}
        aria-hidden="true"
      />
    </button>
  {/if}
{/snippet}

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
  <SaveReadingPreset
    {presets}
    target={presetTarget}
    onClose={closeSavingPreset}
  />
{:else}
  <div class={content.group}>
    <ReadingPresetRow
      bind:this={presetRow}
      {presets}
      target={presetTarget}
      {control}
      class={content.firstRow}
      onSave={() => {
        isSavingPreset = true;
      }}
    />
    <div inert={isTryingPreset} class={[isTryingPreset && "opacity-50"]}>
      {#if isStrip}
        <div class={content.group}>
          <section
            data-slot="setting-row"
            aria-labelledby="{id}-reading"
            class={content.section}
          >
            <h3 id="{id}-reading" class={content.heading}>
              {m.reader_reading_title()}
            </h3>
            <div class={content.group}>
              <ApplyToChoice
                {settings}
                {seriesTitle}
                {control}
                helper={content.helper}
              />
              <ReadingModeSelect {reading} field={content.stripModeField} />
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
            </div>
          </section>
          <section
            data-slot="setting-row"
            aria-labelledby="{id}-strip-screen"
            class={content.section}
          >
            <h3 id="{id}-strip-screen" class={content.heading}>
              {m.reader_screen_title()}
            </h3>
            <div class={content.group}>
              <PageFilterSelect {settings} {control} />
              {@render rotateRow()}
              <CropBordersSwitch {settings} look={switchRow} />
              {#if orientation !== undefined}
                <ReaderOrientationChoice {orientation} />
              {/if}
              <KeepScreenOnSwitch {settings} look={switchRow} />
              <ShowPageCountSwitch {settings} look={switchRow} />
              <LightSliders
                layout={content.sliders}
                showsWarmth={false}
                light={look.light}
                onChange={(light: ReaderLight) => {
                  settings.change("light", light);
                }}
              />
            </div>
          </section>
          <section
            data-slot="setting-row"
            aria-labelledby="{id}-auto"
            class={content.section}
          >
            <h3 id="{id}-auto" class={content.heading}>
              {m.reader_auto_scroll()}
            </h3>
            <div class={content.group}>
              <SettingChoice
                {control}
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
              {#if autoScrollChoice === "set"}
                <AutoScrollSpeedSetting
                  {settings}
                  {seriesTitle}
                  {control}
                  sliders={content.sliders}
                  helper={content.helper}
                />
              {/if}
              <SheetSwitchRow
                label={m.reader_pause_at_end()}
                isOn={look.pausesAtEnd}
                look={switchRow}
                onToggle={(isOn: boolean) => {
                  settings.change("pausesAtEnd", isOn);
                }}
              />
            </div>
          </section>
          <section
            data-slot="setting-row"
            aria-labelledby="{id}-strip-end"
            class={content.section}
          >
            <h3 id="{id}-strip-end" class={content.heading}>
              {m.reader_end_of_book()}
            </h3>
            <div class={content.group}>
              <SheetSwitchRow
                label={m.reader_book_summary()}
                line={m.reader_book_summary_help()}
                isOn={features.showsBookSummary}
                look={switchRow}
                onToggle={(isOn: boolean) => {
                  features.turn("showsBookSummary", isOn);
                }}
              />
              <SkipUpNextSwitch look={switchRow} />
            </div>
          </section>
        </div>
      {:else}
        <div class={content.group}>
          <ApplyToChoice
            {settings}
            {seriesTitle}
            {control}
            helper={content.pagedNote}
          />
          <ReadingModeSelect {reading} field={content.modeField} />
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
          <PageFilterSelect {settings} {control} />
          {@render rotateRow()}
          <SettingChoice
            {control}
            label={m.reader_background()}
            choices={[
              { value: "black", label: m.reader_background_black() },
              { value: "grey", label: m.reader_background_grey() },
              { value: "white", label: m.reader_background_white() },
            ]}
            chosen={look.background}
            onChoose={(background: ReaderBackground) => {
              settings.change("background", background);
            }}
          />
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
          <section
            data-slot="setting-row"
            aria-labelledby="{id}-pages"
            class={content.section}
          >
            <h3 id="{id}-pages" class={content.heading}>
              {m.reader_pages_title()}
            </h3>
            <div class={content.group}>
              <TapZoneSettings {settings} />
              <PageTurnSpeedSelect
                {settings}
                {control}
                helper={content.helper}
                direction={reading.direction}
              />
            </div>
          </section>
          <fieldset data-slot="setting-row" class={content.section}>
            <legend class="contents">
              <span class={content.heading}>{m.reader_light_title()}</span>
            </legend>
            <LightSliders
              layout={content.sliders}
              light={look.light}
              onChange={(light: ReaderLight) => {
                settings.change("light", light);
              }}
            />
          </fieldset>
          <section
            data-slot="setting-row"
            aria-labelledby="{id}-screen"
            class={content.section}
          >
            <h3 id="{id}-screen" class={content.heading}>
              {m.reader_screen_title()}
            </h3>
            <div class={content.group}>
              {#if orientation !== undefined}
                <ReaderOrientationChoice {orientation} />
              {/if}
              <KeepScreenOnSwitch {settings} look={switchRow} />
              <CropBordersSwitch {settings} look={switchRow} />
              <ShowPageCountSwitch {settings} look={switchRow} />
              <VolumeKeysSwitch {settings} look={switchRow} />
            </div>
          </section>
          <section
            data-slot="setting-row"
            aria-labelledby="{id}-end"
            class={content.section}
          >
            <h3 id="{id}-end" class={content.heading}>
              {m.reader_end_of_book()}
            </h3>
            <SkipUpNextSwitch look={switchRow} />
          </section>
          <SmartFeaturesSection
            heading="h3"
            size={content.smartFeaturesSize}
            class={content.smartFeatures}
          />
        </div>
      {/if}
      {#if progressLock !== undefined}
        <SheetSwitchRow
          label={m.reader_lock_progress()}
          line={m.reader_lock_progress_help()}
          isOn={progressLock.isOn}
          onToggle={progressLock.onToggle}
          look={switchRow}
        />
      {/if}
      <ReadingSession {timer} {control} heading={content.heading} />
    </div>
  </div>
{/if}
