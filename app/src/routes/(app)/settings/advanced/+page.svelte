<script lang="ts">
  import { FlaskConical, MoveVertical } from "@lucide/svelte";

  import {
    ANIMATION_GROUPS,
    getAnimationsSetting,
  } from "#lib/appearance/animations.svelte.ts";
  import { getCrashReporting } from "#lib/crash-report/crash-reporting.svelte.ts";
  import { CrashTests } from "#lib/crash-tests/crash-tests.ts";
  import CrashTestList from "#lib/crash-tests/CrashTestList.svelte";
  import { commands } from "#lib/ipc/bindings.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import TapOpenTabChoice from "#lib/navigation/TapOpenTabChoice.svelte";
  import { GROUP_PLATE } from "#lib/page/plates.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScheduledRescansSetting } from "#lib/scheduled-rescans/scheduled-rescans.svelte.ts";
  import { FLUSH_LIST_HEADING } from "#lib/settings/android-flush-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import SettingSelect from "#lib/settings/SettingSelect.svelte";
  import SettingsEntries from "#lib/settings/SettingsEntries.svelte";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";
  import ValueLinkRow from "#lib/settings/ValueLinkRow.svelte";
  import {
    getUndoSetting,
    UNDO_WINDOWS_SECONDS,
  } from "#lib/notices/undo-setting.svelte.ts";

  import type { PageProps } from "./$types";

  const NOTE_ICON_SIZE = 19;

  let { data }: PageProps = $props();

  const tests = new CrashTests(commands, getCrashReporting());
  const scheduledRescans = getScheduledRescansSetting();
  const undo = getUndoSetting();
  const animations = getAnimationsSetting();
  const animationsOn = $derived(
    ANIMATION_GROUPS.filter((group) => animations.isOn(group)).length,
  );
  const animationsSummary = $derived.by(() => {
    if (animationsOn === ANIMATION_GROUPS.length) {
      return m.animations_summary_all_on();
    }
    return animationsOn === 0
      ? m.animations_summary_all_off()
      : m.animations_summary_some({
          on: animationsOn,
          total: ANIMATION_GROUPS.length,
        });
  });
  const undoHeadingId = $props.id();
  const navigationHeadingId = `${undoHeadingId}-navigation`;
  const android = androidListLook();
  const isIos = currentPlatform() === "ios";
  const androidPhone = new AndroidPhone();
  const isCheckingFolders = $derived(
    scheduledRescans.isOnFor(data.appInfo.platform),
  );
</script>

{#snippet undoRows()}
  <SettingSwitch
    bleeds
    label={m.advanced_offer_undo()}
    description={m.advanced_offer_undo_help()}
    isOn={undo.rules.isOffered}
    onToggle={() => {
      undo.choose({ isOffered: !undo.rules.isOffered });
    }}
  />
  {#if isIos}
    <ValueLinkRow
      route="/(app)/settings/advanced/keep-undo"
      label={m.advanced_keep_undo()}
      value={m.advanced_undo_seconds({ count: undo.rules.windowSeconds })}
    />
  {:else}
    <SettingSelect
      label={m.advanced_keep_undo()}
      options={UNDO_WINDOWS_SECONDS.map((seconds) => ({
        value: String(seconds),
        label: m.advanced_undo_seconds({ count: seconds }),
      }))}
      value={String(undo.rules.windowSeconds)}
      onChoose={(value) => {
        const chosen = UNDO_WINDOWS_SECONDS.find(
          (seconds) => String(seconds) === value,
        );
        if (chosen !== undefined) {
          undo.choose({ windowSeconds: chosen });
        }
      }}
    />
  {/if}
  <SettingSwitch
    bleeds
    label={isIos ? m.advanced_hold_undo_touch() : m.advanced_hold_undo()}
    isOn={undo.rules.holdsWhileHoveredOrFocused}
    onToggle={() => {
      undo.choose({
        holdsWhileHoveredOrFocused: !undo.rules.holdsWhileHoveredOrFocused,
      });
    }}
  />
  <SettingSwitch
    bleeds
    label={isIos
      ? m.advanced_wait_undo_voiceover()
      : m.advanced_wait_undo_screen_reader()}
    description={isIos
      ? m.advanced_wait_undo_voiceover_help()
      : m.advanced_wait_undo_screen_reader_help()}
    isOn={undo.rules.waitsForScreenReader}
    onToggle={() => {
      undo.choose({ waitsForScreenReader: !undo.rules.waitsForScreenReader });
    }}
  />
{/snippet}

{#snippet folderCheck(look: string)}
  <SettingSwitch
    bleeds
    label={m.advanced_scheduled_rescans()}
    description={m.advanced_scheduled_rescans_help()}
    isOn={isCheckingFolders}
    onToggle={() => {
      scheduledRescans.turn(!isCheckingFolders);
    }}
    class={look}
  />
{/snippet}

<SettingsGround>
  <SectionHeading title={m.advanced_title()} />
  <div
    class="mbs-pane-gap flex flex-col gap-pane-gap ios:max-medium:mbs-sm android:mbs-none android:gap-none"
  >
    <SettingsEntries
      entries={[
        {
          route: "/(app)/settings/advanced/animations",
          icon: MoveVertical,
          iconName: "move-vertical",
          label: m.animations_title(),
          summary: animationsSummary,
          isValue: true,
        },
      ]}
    />
    {#if androidPhone.isOn}
      <section
        data-settings-group
        aria-labelledby={navigationHeadingId}
        class="flex flex-col"
      >
        <h2 id={navigationHeadingId} class={FLUSH_LIST_HEADING}>
          {m.navigation_settings_title()}
        </h2>
        <TapOpenTabChoice />
      </section>
    {/if}
    {#if isIos}
      <IosGroup heading={m.advanced_undo()} headingId={undoHeadingId}>
        {@render undoRows()}
      </IosGroup>
      <IosGroup>{@render folderCheck("")}</IosGroup>
    {:else}
      <section
        data-settings-group
        aria-labelledby={undoHeadingId}
        class={[
          "flex flex-col rounded-card border border-border bg-card android:border-0 linux:border-0 linux:shadow-card-rest",
          !android.isOn && "divide-y divide-border overflow-hidden",
          GROUP_PLATE,
        ]}
      >
        <h2
          id={undoHeadingId}
          class={android.isOn
            ? FLUSH_LIST_HEADING
            : "px-lg pbs-md pbe-xs text-small font-semibold"}
        >
          {m.advanced_undo()}
        </h2>
        {@render undoRows()}
      </section>
      {#if !android.isOn}
        {@render folderCheck(
          "rounded-card border border-border bg-card linux:border-0 linux:shadow-card-rest",
        )}
      {/if}
    {/if}
    {#if data.appInfo.isDevelopmentBuild}
      <div class="flex flex-col gap-pane-gap android:mbs-pane-gap">
        <div
          role="note"
          class="flex items-start gap-md rounded-card border border-border bg-card py-md ps-md pe-list-row linux:border-0 linux:shadow-card-rest touch:max-medium:ps-list-row ios-grouped:rounded-native-group ios-grouped:border-0 ios-grouped:bg-native-group ios-grouped:ps-lg"
        >
          <span
            aria-hidden="true"
            class="flex shrink-0 items-center justify-center rounded-tile bg-accent-soft block-tile inline-tile"
          >
            <FlaskConical size={NOTE_ICON_SIZE} />
          </span>
          <span
            class="flex flex-1 flex-col gap-2xs self-center min-inline-none"
          >
            <span class="text-label font-bold touch:max-medium:text-callout">
              {m.advanced_note_title()}
            </span>
            <span class="text-detail opacity-85">{m.advanced_note_body()}</span>
          </span>
        </div>
        <CrashTestList {tests} version={data.appInfo.version} />
      </div>
    {/if}
  </div>
</SettingsGround>
