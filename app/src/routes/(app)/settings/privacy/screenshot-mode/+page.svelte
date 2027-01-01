<script lang="ts">
  import { AppWindow, Keyboard, Smartphone } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
    ROW_SUBTITLE_MUTED_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { GROUP_PLATE } from "#lib/page/plates.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import type { KeyCombination } from "#lib/screenshot-mode/key-combination.ts";
  import { getScreenshotModeShortcut } from "#lib/screenshot-mode/shortcut-setting.svelte.ts";
  import ShortcutDialog from "#lib/screenshot-mode/ShortcutDialog.svelte";
  import ShortcutKeys from "#lib/screenshot-mode/ShortcutKeys.svelte";
  import { screenshotModeSummary } from "#lib/screenshot-mode/status.ts";
  import { radiosLook } from "#lib/settings/radios-look.ts";
  import { FLUSH_LIST, FLUSH_NOTE } from "#lib/settings/android-flush-look.ts";
  import {
    IOS_NOTE,
    IOS_PLATE,
    IOS_ROW,
    IOS_TWO_LINE_ROW,
  } from "#lib/settings/ios-group-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import RowLead from "#lib/settings/RowLead.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import SettingSelect from "#lib/settings/SettingSelect.svelte";
  import { CARD_HEADING, ROWS_CARD } from "#lib/settings/setting-row-look.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";
  import ValueLinkRow from "#lib/settings/ValueLinkRow.svelte";

  import type { PageProps } from "./$types";

  type SwitchedOption = "blankReaderPages" | "showLabel";

  const SWITCHED_OPTIONS: readonly SwitchedOption[] = [
    "blankReaderPages",
    "showLabel",
  ];
  const AFTER_AN_HOUR = "hour";
  const NEVER = "never";
  const ROW_ICON_SIZE = currentPlatform() === "linux" ? 16 : 18;
  const ANDROID_ROW_ICON_SIZE = 24;
  const ANDROID_MAIN_SWITCH =
    "my-sm rounded-android-xl bg-native-accent-soft ps-xl pe-lg py-md **:text-on-accent-soft";
  const ANDROID_MAIN_SWITCH_TITLE =
    "text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title";
  const CARD = [
    "flex flex-col overflow-hidden rounded-card border border-border bg-card linux:border-0 linux:py-setting-card linux:shadow-card-rest",
    GROUP_PLATE,
  ];
  const FLAT_CARD = "flex flex-col";

  let { data }: PageProps = $props();

  const screenshotMode = getScreenshotMode();
  const shortcut = getScreenshotModeShortcut();
  const timeFormat = getTimeFormatSetting();
  const isIos = currentPlatform() === "ios";
  const hasKeyboard = $derived(isPointer(data.appInfo.platform));
  const trayName = $derived(
    data.appInfo.platform === "macos"
      ? m.screenshot_mode_menu_bar()
      : m.screenshot_mode_tray(),
  );
  const quicklyId = $props.id();
  const android = androidListLook();
  const androidHeading = radiosLook(true).heading;

  let isChangingShortcut = $state(false);

  const OPTION_TEXT = {
    blankReaderPages: {
      label: m.screenshot_mode_blank_pages,
      help: m.screenshot_mode_blank_pages_help,
    },
    showLabel: {
      label: m.screenshot_mode_show_label,
      help: () =>
        hasKeyboard
          ? m.screenshot_mode_show_label_help_desktop()
          : m.screenshot_mode_show_label_help(),
    },
  } satisfies Record<
    SwitchedOption,
    { label: () => string; help: () => string }
  >;
</script>

{#snippet longPress()}
  <div
    class={[
      "flex items-center gap-md px-lg pbs-xs pbe-md",
      IOS_ROW,
      IOS_TWO_LINE_ROW,
    ]}
  >
    <RowLead
      icon={Smartphone}
      iconName="smartphone"
      size={ROW_ICON_SIZE}
      tile="flex shrink-0 items-center justify-center rounded-tile border border-border bg-card block-entry-tile inline-entry-tile android:border-0 android:bg-transparent android:text-muted"
    />
    <span
      class="flex flex-1 flex-col gap-2xs min-inline-none ios-grouped:gap-none"
    >
      <span class={["font-semibold android:font-regular", IOS_ROW_TITLE_TYPE]}>
        {m.screenshot_mode_long_press()}
      </span>
      <span
        class={[
          "text-detail text-muted android:text-native-row-subtitle",
          IOS_ROW_SUBTITLE_TYPE,
        ]}
      >
        {m.screenshot_mode_long_press_help()}
      </span>
    </span>
  </div>
{/snippet}

<SettingsGround>
  <SectionHeading
    title={m.screenshot_mode_title()}
    parent={{ route: "/(app)/settings/privacy", title: m.privacy_title() }}
  />
  <div
    class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm android:mbs-none android:gap-none"
  >
    <div
      data-settings-group
      class={["flex flex-col", !android.isOn && "gap-sm ios:gap-xl"]}
    >
      <p
        class={android.isOn
          ? FLUSH_NOTE
          : isIos
            ? IOS_NOTE
            : "text-detail text-muted linux:text-small"}
      >
        {m.screenshot_mode_intro()}
      </p>
      <div
        class={android.isOn
          ? FLAT_CARD
          : isIos
            ? IOS_PLATE
            : [ROWS_CARD, GROUP_PLATE]}
      >
        <SettingSwitch
          bleeds={!android.isOn}
          label={m.screenshot_mode_title()}
          description={screenshotModeSummary(
            screenshotMode.activity,
            timeFormat.hourCycle,
          )}
          isOn={screenshotMode.isOn}
          onToggle={() => {
            screenshotMode.toggle();
          }}
          class={android.isOn ? ANDROID_MAIN_SWITCH : ""}
          labelClass={android.isOn ? ANDROID_MAIN_SWITCH_TITLE : undefined}
        />
        {#if isIos}
          <ValueLinkRow
            route="/(app)/settings/privacy/screenshot-mode/turn-off-after"
            label={m.screenshot_mode_turn_off_after()}
            value={screenshotMode.options.turnOffAfterAnHour
              ? m.screenshot_mode_turn_off_hour()
              : m.screenshot_mode_turn_off_never()}
          />
        {:else}
          <SettingSelect
            label={m.screenshot_mode_turn_off_after()}
            options={[
              {
                value: AFTER_AN_HOUR,
                label: m.screenshot_mode_turn_off_hour(),
              },
              { value: NEVER, label: m.screenshot_mode_turn_off_never() },
            ]}
            value={screenshotMode.options.turnOffAfterAnHour
              ? AFTER_AN_HOUR
              : NEVER}
            onChoose={(value) => {
              screenshotMode.choose({
                option: "turnOffAfterAnHour",
                isChosen: value === AFTER_AN_HOUR,
              });
            }}
          />
        {/if}
        {#each SWITCHED_OPTIONS as option (option)}
          <SettingSwitch
            bleeds
            label={OPTION_TEXT[option].label()}
            description={OPTION_TEXT[option].help()}
            isOn={screenshotMode.options[option]}
            onToggle={() => {
              screenshotMode.choose({
                option,
                isChosen: !screenshotMode.options[option],
              });
            }}
          />
        {/each}
      </div>
    </div>

    {#if isIos}
      <IosGroup heading={m.screenshot_mode_quickly()} headingId={quicklyId}>
        {@render longPress()}
      </IosGroup>
    {:else}
      <section
        data-settings-group
        aria-labelledby={quicklyId}
        class={android.isOn ? FLUSH_LIST : CARD}
      >
        <h2 id={quicklyId} class={android.isOn ? androidHeading : CARD_HEADING}>
          {m.screenshot_mode_quickly()}
        </h2>
        {#if hasKeyboard}
          <div
            class="flex flex-wrap items-center gap-md px-lg pbs-xs pbe-md linux:px-xl linux:py-md"
          >
            <span
              aria-hidden="true"
              class="flex shrink-0 items-center justify-center rounded-tile border border-border bg-card block-entry-tile inline-entry-tile linux:bg-chip"
            >
              <Keyboard size={ROW_ICON_SIZE} />
            </span>
            <span
              class="flex grow flex-col gap-2xs min-inline-none linux:gap-xs"
            >
              <span
                class="font-semibold linux:font-medium desktop:text-callout linux:desktop:text-small"
              >
                {m.screenshot_mode_shortcut()}
              </span>
              <span class="text-detail text-muted linux:text-small">
                {m.screenshot_mode_shortcut_help()}
              </span>
            </span>
            <ShortcutKeys
              combination={shortcut.combination}
              platform={data.appInfo.platform}
            />
            <Button
              type="button"
              look="outline"
              aria-label={m.screenshot_mode_shortcut_change_label()}
              class="shrink-0 px-md text-small min-block-pointer-button"
              onclick={() => {
                isChangingShortcut = true;
              }}
            >
              {m.screenshot_mode_shortcut_change()}
            </Button>
          </div>
          <div
            class="flex items-center gap-md border-bs border-border px-lg py-md linux:px-xl"
          >
            <span
              aria-hidden="true"
              class="flex shrink-0 items-center justify-center rounded-tile border border-border bg-card block-entry-tile inline-entry-tile linux:bg-chip"
            >
              <AppWindow size={ROW_ICON_SIZE} />
            </span>
            <span
              class="flex flex-1 flex-col gap-2xs min-inline-none linux:gap-xs"
            >
              <span
                class="font-semibold linux:font-medium desktop:text-callout linux:desktop:text-small"
              >
                {trayName}
              </span>
              <span class="text-detail text-muted linux:text-small">
                {m.screenshot_mode_tray_help()}
              </span>
            </span>
          </div>
        {:else if android.isOn}
          <div class="flex items-start gap-lg py-md ps-lg pe-xl">
            <Icon
              name="smartphone"
              size={ANDROID_ROW_ICON_SIZE}
              class="shrink-0 text-muted"
            />
            <span class="flex flex-1 flex-col min-inline-none">
              <span class={ROW_TITLE_TYPE}>
                {m.screenshot_mode_long_press()}
              </span>
              <span class={ROW_SUBTITLE_MUTED_TYPE}>
                {m.screenshot_mode_long_press_help()}
              </span>
            </span>
          </div>
        {:else}
          {@render longPress()}
        {/if}
      </section>
    {/if}
  </div>
</SettingsGround>

{#if isChangingShortcut}
  <ShortcutDialog
    platform={data.appInfo.platform}
    current={shortcut.combination}
    onSave={(combination: KeyCombination) => {
      shortcut.choose(combination);
    }}
    onClose={() => {
      isChangingShortcut = false;
    }}
  />
{/if}
