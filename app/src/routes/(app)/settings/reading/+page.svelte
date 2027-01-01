<script lang="ts">
  import { IOS_ROW_TITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { Snippet } from "svelte";

  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { Slider } from "#lib/components/ui/slider/index.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import {
    newSeriesReadingMode,
    READING_MODE_CHOICES,
    type ReadingModeChoice,
  } from "#lib/reader/reading-direction.svelte.ts";
  import {
    READING_MODE_NAMES,
    TAP_ZONE_NAMES,
  } from "#lib/reader/reader-names.ts";
  import {
    readerDefaults,
    SCREENS_PER_MINUTE,
  } from "#lib/reader/reader-settings.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPhone, phoneOf } from "#lib/page/platform.ts";
  import { phoneOrTablet } from "#lib/page/this-device.svelte.ts";
  import { saysWhereABookOpened } from "#lib/reader/opening-notice.ts";
  import { readerHints } from "#lib/reader/reader-hints.svelte.ts";
  import { hasVolumeKeys } from "#lib/reader/volume-keys.ts";
  import type { SwipeSide } from "#lib/series/swipe.ts";
  import {
    getSwipeActionsSetting,
    type SwipeAction,
    swipeChoicesOn,
  } from "#lib/series/swipe-actions.svelte.ts";
  import LongStripSpeedRow from "#lib/reader/LongStripSpeedRow.svelte";
  import SmartFeaturesSection from "#lib/reader/SmartFeaturesSection.svelte";
  import TapGuideReplay from "#lib/reader/TapGuideReplay.svelte";
  import TapGuideSwitch from "#lib/reader/TapGuideSwitch.svelte";
  import TapZoneSettings from "#lib/reader/TapZoneSettings.svelte";
  import {
    ANDROID_CHOICE_CARD,
    FLUSH_FOOTER,
    FLUSH_LIST_HEADING,
    FLUSH_NOTE,
    FLUSH_STACKED_ROW,
  } from "#lib/settings/android-flush-look.ts";
  import { IOS_BARE_ROW, IOS_NOTE } from "#lib/settings/ios-group-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import SettingChoiceRow from "#lib/settings/SettingChoiceRow.svelte";
  import {
    CARD_SWITCH,
    LINUX_GROUP_HEADING,
    LINUX_SETTING_NAME,
    SETTING_CARD,
    SWITCH_CARD,
  } from "#lib/settings/setting-row-look.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";
  import ValueLinkRow from "#lib/settings/ValueLinkRow.svelte";
  import { getSkipUpNextSetting } from "#lib/up-next/skip-up-next.svelte.ts";

  const SWIPE_LABELS = {
    bookmark: m.reading_swipe_bookmark,
    markRead: m.reading_swipe_mark_read,
    nothing: m.reading_swipe_nothing,
  } satisfies Record<SwipeAction, () => string>;
  const SWIPES = [
    { side: "towardEnd", label: m.reading_swipe_right },
    { side: "towardStart", label: m.reading_swipe_left },
  ] as const satisfies readonly { side: SwipeSide; label: () => string }[];

  const guideRows: Snippet = tapGuideRows;
  const switches: Snippet = deviceSwitches;
  const skipSwitch: Snippet = skipUpNextSwitch;
  const flushSwipes: Snippet = flushSwipeRows;

  const defaults = readerDefaults();
  const hints = readerHints();
  const width = new WindowWidth();
  const android = androidListLook();
  const isIos = currentPlatform() === "ios";
  const isLinux = currentPlatform() === "linux";
  const GROUP_TITLE = `font-semibold ${LINUX_GROUP_HEADING}`;
  const cardRow = $derived(android.isOn || isIos ? "" : CARD_SWITCH);
  const isAndroid = currentPlatform() === "android";
  const isOnPhone = $derived(isPhone(currentPlatform(), width.current));
  const isAndroidPhone = $derived(
    phoneOf(currentPlatform(), width.current) === "android",
  );
  const swipeChoices = $derived(
    swipeChoicesOn(phoneOf(currentPlatform(), width.current)),
  );

  const skipUpNext = getSkipUpNextSetting();
  const swipeActions = getSwipeActionsSetting();
  const swipesId = $props.id();
  const tapZonesId = `${swipesId}-zones`;
  const modeId = `${swipesId}-mode`;
  const endId = `${swipesId}-end`;
  const speedId = `${swipesId}-speed`;
  const newSeries = newSeriesReadingMode();

  const newSeriesChoices = $derived(
    READING_MODE_CHOICES.map((choice) => ({
      value: choice,
      label: READING_MODE_NAMES[choice](),
    })),
  );
  const newSeriesChoicesWithHint = $derived(
    newSeriesChoices.map((choice) =>
      choice.value === "automatic"
        ? { ...choice, hint: m.reading_mode_automatic_hint() }
        : choice,
    ),
  );

  function chooseNewSeriesMode(choice: ReadingModeChoice): void {
    newSeries.choose(choice);
  }
</script>

{#snippet tapGuideRows()}
  <TapGuideSwitch bleeds={android.isOn} class={cardRow} />
  <TapGuideReplay bleeds={android.isOn} class={cardRow} />
{/snippet}

{#snippet deviceSwitches()}
  <SettingSwitch
    label={m.reader_show_page_count()}
    isOn={defaults.look.showsPageCount}
    onToggle={() => {
      defaults.change("showsPageCount", !defaults.look.showsPageCount);
    }}
    bleeds={android.isOn}
    class={cardRow}
  />
  {#if hasVolumeKeys(currentPlatform())}
    <SettingSwitch
      label={m.reader_volume_keys()}
      isOn={defaults.look.turnsPagesWithVolumeKeys}
      onToggle={() => {
        defaults.change(
          "turnsPagesWithVolumeKeys",
          !defaults.look.turnsPagesWithVolumeKeys,
        );
      }}
      bleeds={android.isOn}
      class={cardRow}
    />
  {/if}
  <SettingSwitch
    label={m.reading_keep_screen_on()}
    isOn={defaults.look.keepsScreenOn}
    onToggle={() => {
      defaults.change("keepsScreenOn", !defaults.look.keepsScreenOn);
    }}
    bleeds={android.isOn}
    class={cardRow}
  />
  {#if saysWhereABookOpened(currentPlatform())}
    <SettingSwitch
      label={m.reading_resume_notice()}
      description={m.reading_resume_notice_help()}
      isOn={hints.showsResumeNotice(isOnPhone)}
      onToggle={() => {
        hints.turnResumeNotice(!hints.showsResumeNotice(isOnPhone));
      }}
      bleeds={android.isOn}
      class={cardRow}
    />
  {/if}
{/snippet}

{#snippet flushSwipeRows()}
  <div data-settings-group class="flex flex-col">
    <h2 id={swipesId} class={FLUSH_LIST_HEADING}>{m.reading_swipes()}</h2>
    {#each SWIPES as { side, label } (side)}
      <SettingChoiceRow
        title={label()}
        value={SWIPE_LABELS[swipeActions.actionFor(side, swipeChoices)]()}
        choices={swipeChoices.actions.map((action) => ({
          value: action,
          label: SWIPE_LABELS[action](),
        }))}
        chosen={swipeActions.actionFor(side, swipeChoices)}
        onChoose={(action: SwipeAction) => {
          swipeActions.choose(side, action);
        }}
      />
    {/each}
    {#if !isAndroidPhone}
      <p class={FLUSH_FOOTER}>{m.reading_swipes_help()}</p>
    {/if}
  </div>
{/snippet}

{#snippet skipUpNextSwitch()}
  <SettingSwitch
    label={m.reading_skip_up_next()}
    description={m.reading_skip_up_next_help()}
    isOn={skipUpNext.isOn}
    onToggle={() => {
      skipUpNext.turn(!skipUpNext.isOn);
    }}
    bleeds={android.isOn}
    class={cardRow}
  />
{/snippet}

{#snippet swipeSegments({ side, label }: (typeof SWIPES)[number])}
  <span
    id="{swipesId}-{side}"
    class={["text-detail font-medium", IOS_ROW_TITLE_TYPE]}
  >
    {label()}
  </span>
  <SegmentedControl
    options={swipeChoices.actions}
    labels={SWIPE_LABELS}
    chosen={swipeActions.actionFor(side, swipeChoices)}
    labelledBy="{swipesId}-{side}"
    describedBy="{swipesId}-hint"
    size="small"
    onChoose={(action: SwipeAction) => {
      swipeActions.choose(side, action);
    }}
  />
{/snippet}

<SettingsGround>
  <SectionHeading title={m.reading_title()} />
  <div
    class={[
      "mbs-pane-gap flex flex-col ios:max-medium:mbs-sm android:mbs-none",
      !android.isOn && "gap-xl",
    ]}
  >
    <div
      data-settings-group
      class={["flex flex-col", !android.isOn && "gap-sm ios-grouped:gap-xl"]}
    >
      <p
        class={android.isOn
          ? FLUSH_NOTE
          : isIos
            ? IOS_NOTE
            : "text-detail text-muted linux:text-small"}
      >
        {m.reading_defaults_intro()}
      </p>
      {#if android.isOn}
        <SettingChoiceRow
          title={m.reading_mode_new_series()}
          value={READING_MODE_NAMES[newSeries.choice]()}
          choices={newSeriesChoicesWithHint}
          chosen={newSeries.choice}
          onChoose={chooseNewSeriesMode}
        />
      {:else if isAndroid}
        <section class={ANDROID_CHOICE_CARD}>
          <SettingChoiceRow
            bleed=""
            title={m.reading_mode_new_series()}
            value={READING_MODE_NAMES[newSeries.choice]()}
            choices={newSeriesChoicesWithHint}
            chosen={newSeries.choice}
            onChoose={chooseNewSeriesMode}
          />
        </section>
      {:else if isIos}
        <IosGroup>
          <ValueLinkRow
            route="/(app)/settings/reading/reading-mode"
            label={m.reading_mode_new_series()}
            value={READING_MODE_NAMES[newSeries.choice]()}
          />
        </IosGroup>
      {:else}
        <section
          class="flex flex-col gap-sm rounded-card border border-border bg-card p-list-row expanded:grid expanded:grid-cols-setting-grid expanded:items-center expanded:gap-x-md linux:border-0 linux:px-xl linux:py-lg linux:shadow-card-rest"
        >
          <label
            id="{modeId}-label"
            for={modeId}
            class={["font-semibold", LINUX_SETTING_NAME]}
          >
            {m.reading_mode_new_series()}
          </label>
          <NativeSelect
            class="expanded:inline-setting-control"
            id={modeId}
            aria-labelledby="{modeId}-label"
            aria-describedby="{modeId}-help"
            value={newSeries.choice}
            choices={newSeriesChoices}
            onChoose={chooseNewSeriesMode}
          />
          <p
            id="{modeId}-help"
            class="col-span-full text-footnote text-muted linux:text-small"
          >
            {m.reading_mode_new_series_help()}
          </p>
        </section>
      {/if}
    </div>
    {#if android.isOn}
      <div class="flex flex-col">
        <TapZoneSettings settings={defaults} usesAndroidRow />
        {@render guideRows()}
        {@render switches()}
      </div>
    {:else if isIos}
      <IosGroup>
        <ValueLinkRow
          route="/(app)/settings/reading/tap-zones"
          label={m.reader_tap_zones()}
          value={TAP_ZONE_NAMES[defaults.look.tapZones]()}
        />
        {@render switches()}
      </IosGroup>
    {:else}
      <section aria-labelledby={tapZonesId} class={SWITCH_CARD}>
        <h2 id={tapZonesId} class={GROUP_TITLE}>{m.reader_tap_zones()}</h2>
        <TapZoneSettings settings={defaults} labelledBy={tapZonesId} />
        {@render guideRows()}
        {@render switches()}
        {#if isLinux}
          <LongStripSpeedRow settings={defaults} />
        {/if}
      </section>
    {/if}
    {#if android.isOn}
      {#if !isAndroidPhone}
        <div data-settings-group class="flex flex-col">
          <h2 class={FLUSH_LIST_HEADING}>{m.reader_auto_scroll()}</h2>
          <div class={FLUSH_STACKED_ROW}>
            <p id={speedId}>
              {m.reading_long_strip_speed({
                count: defaults.look.screensPerMinute,
              })}
            </p>
            <Slider
              aria-labelledby={speedId}
              min={SCREENS_PER_MINUTE.slowest}
              max={SCREENS_PER_MINUTE.fastest}
              step={SCREENS_PER_MINUTE.step}
              bind:value={
                () => defaults.look.screensPerMinute,
                (screens: number) => {
                  defaults.change("screensPerMinute", screens);
                }
              }
            />
            <p class="text-native-row-subtitle text-muted">
              {m.reading_long_strip_speed_help({
                slowest: SCREENS_PER_MINUTE.slowest,
                fastest: SCREENS_PER_MINUTE.fastest,
              })}
            </p>
          </div>
        </div>
      {/if}
      <div data-settings-group class="flex flex-col">
        <h2 id={endId} class={FLUSH_LIST_HEADING}>{m.reader_end_of_book()}</h2>
        {@render skipSwitch()}
      </div>
      {#if isAndroidPhone}
        {@render flushSwipes()}
      {/if}
    {:else if isIos}
      <IosGroup heading={m.reader_end_of_book()} headingId={endId}>
        {@render skipSwitch()}
      </IosGroup>
    {:else}
      <section aria-labelledby={endId} class={SWITCH_CARD}>
        <h2 id={endId} class={GROUP_TITLE}>{m.reader_end_of_book()}</h2>
        {@render skipSwitch()}
      </section>
    {/if}
    <SmartFeaturesSection
      heading="h2"
      size="regular"
      class={android.isOn || isIos ? "" : SETTING_CARD}
    />
    {#if android.isOn}
      {#if !isAndroidPhone}
        {@render flushSwipes()}
      {/if}
    {:else if isIos}
      <IosGroup
        heading={m.reading_swipes()}
        headingId={swipesId}
        note={phoneOrTablet(m.reading_swipes_help, m.reading_swipes_help_ipad)}
        noteId="{swipesId}-hint"
      >
        {#each SWIPES as swipe (swipe.side)}
          <div class={IOS_BARE_ROW}>{@render swipeSegments(swipe)}</div>
        {/each}
      </IosGroup>
    {:else}
      <section aria-labelledby={swipesId} class={SWITCH_CARD}>
        <h2 id={swipesId} class={GROUP_TITLE}>{m.reading_swipes()}</h2>
        <p id="{swipesId}-hint" class="text-footnote text-muted">
          {m.reading_swipes_help()}
        </p>
        {#each SWIPES as swipe (swipe.side)}
          {@render swipeSegments(swipe)}
        {/each}
      </section>
    {/if}
  </div>
</SettingsGround>
