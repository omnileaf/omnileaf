<script lang="ts">
  import { Lock, ScanEye, ShieldCheck } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { appLockSummary } from "#lib/app-lock/app-lock.ts";
  import {
    CRASH_REPORT_CHOICES,
    type CrashReportChoice,
    getCrashReportSetting,
  } from "#lib/crash-report/choice.svelte.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { FLUSH_BLEED } from "#lib/settings/android-flush-look.ts";
  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import WidthWording from "#lib/page/WidthWording.svelte";
  import { atEveryWidth, type WordingByWidth } from "#lib/page/wording.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { permissionsSummary } from "#lib/permissions/permissions.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { IOS_BARE_ROW, IOS_NOTE } from "#lib/settings/ios-group-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import SettingRadios from "#lib/settings/SettingRadios.svelte";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { screenshotModeSummary } from "#lib/screenshot-mode/status.ts";
  import SettingsEntries from "#lib/settings/SettingsEntries.svelte";
  import { offersUpdateCheck } from "#lib/updates/update-check.svelte.ts";

  import type { PageProps } from "./$types";

  const CHOICE_LABELS = {
    ask: m.crash_reports_ask,
    always: m.crash_reports_always,
    never: m.crash_reports_never,
  } satisfies Record<CrashReportChoice, () => string>;

  const NOTHING_LEAVES_ON_TOUCH: WordingByWidth = {
    onPhones: m.privacy_nothing_leaves_phone,
    fromMedium: m.privacy_nothing_leaves_tablet,
  };
  const NOTHING_LEAVES_ON_DESKTOP = atEveryWidth(
    m.privacy_nothing_leaves_computer,
  );
  const NOTE_ICON_SIZE = 14;
  const IOS_ICON_NOTE = `gap-sm ${IOS_NOTE}`;
  const ANDROID_NOTE = `${FLUSH_BLEED} gap-native-row-gap px-lg py-sm text-native-row-subtitle`;

  let { data }: PageProps = $props();

  const isIos = currentPlatform() === "ios";
  const note: Snippet = nothingLeaves;
  const android = androidListLook();
  const phone = new AndroidPhone();
  const crashReports = getCrashReportSetting();
  const screenshotMode = getScreenshotMode();
  const timeFormat = getTimeFormatSetting();
  const sendsReportsOnItsOwn = $derived(crashReports.choice === "always");
  const asksEachTime = $derived(crashReports.choice === "ask");
  const checksForUpdates = $derived(offersUpdateCheck(data.appInfo));

  const headingId = $props.id();
  const hintId = `${headingId}-hint`;
</script>

{#snippet crashReportChoice()}
  <SegmentedControl
    options={CRASH_REPORT_CHOICES}
    labels={CHOICE_LABELS}
    chosen={crashReports.choice}
    labelledBy={headingId}
    describedBy={asksEachTime ? hintId : undefined}
    onChoose={(choice: CrashReportChoice) => {
      crashReports.choose(choice);
    }}
  />
{/snippet}

{#snippet nothingLeaves()}
  {#if !sendsReportsOnItsOwn || checksForUpdates}
    <p
      class={[
        "flex items-start text-muted",
        android.isOn
          ? ANDROID_NOTE
          : isIos
            ? IOS_ICON_NOTE
            : "gap-xs px-2xs text-footnote",
      ]}
    >
      {#if android.isOn}
        <Icon name="shield-check" class="shrink-0" />
      {:else}
        <ShieldCheck
          size={NOTE_ICON_SIZE}
          aria-hidden="true"
          class="mbs-2xs shrink-0"
        />
      {/if}
      <span class="min-inline-none">
        {#if !sendsReportsOnItsOwn}
          <WidthWording
            wording={isPointer(data.appInfo.platform)
              ? NOTHING_LEAVES_ON_DESKTOP
              : NOTHING_LEAVES_ON_TOUCH}
          />
        {/if}
        {#if checksForUpdates}
          {m.privacy_checks_for_updates()}
        {/if}
      </span>
    </p>
  {/if}
{/snippet}

<SettingsGround>
  <SectionHeading title={m.privacy_title()} />
  <div
    class="mbs-pane-gap flex flex-col gap-lg ios:gap-sm ios:max-medium:mbs-sm android:mbs-none"
  >
    <SettingsEntries
      entries={[
        ...(data.appLock.kind === "unavailable"
          ? []
          : [
              {
                route: "/(app)/settings/privacy/app-lock",
                icon: Lock,
                iconName: "lock",
                label: m.app_lock_title(),
                hasChevron: true,
                ...(data.appLock.kind === "read"
                  ? { summary: appLockSummary(data.appLock.lock) }
                  : {}),
              } as const,
            ]),
        {
          route: "/(app)/settings/privacy/screenshot-mode",
          icon: ScanEye,
          iconName: "scan-eye",
          label: m.screenshot_mode_title(),
          summary: screenshotModeSummary(
            screenshotMode.activity,
            timeFormat.hourCycle,
          ),
        },
        {
          route: "/(app)/settings/privacy/permissions",
          icon: ShieldCheck,
          iconName: "shield-check",
          label: m.permissions_title(),
          summary: permissionsSummary(data.folderCount),
        },
      ]}
    />
    {#if !android.isOn}
      {@render note()}
    {/if}
  </div>
  {#if android.isOn}
    <SettingRadios
      title={m.privacy_crash_reports()}
      options={CRASH_REPORT_CHOICES}
      labels={{
        ask: m.crash_reports_ask(),
        always: m.crash_reports_always(),
        never: m.crash_reports_never(),
      }}
      hints={{ ask: m.privacy_crash_reports_hint() }}
      chosen={crashReports.choice}
      onChoose={(choice: CrashReportChoice) => {
        crashReports.choose(choice);
      }}
    />
    <div class={[!phone.isOn && "mbs-md"]}>{@render note()}</div>
  {:else if isIos}
    <div class="mbs-xl">
      <IosGroup
        heading={m.privacy_crash_reports()}
        {headingId}
        note={asksEachTime ? m.privacy_crash_reports_hint() : undefined}
        noteId={hintId}
      >
        <div class={IOS_BARE_ROW}>{@render crashReportChoice()}</div>
      </IosGroup>
    </div>
  {:else}
    <section
      aria-labelledby={headingId}
      class="mbs-xl flex flex-col gap-sm touch:max-medium:rounded-list touch:max-medium:border touch:max-medium:border-border touch:max-medium:bg-card touch:max-medium:p-list-row"
    >
      <h2
        id={headingId}
        class="font-semibold touch:medium:text-label touch:medium:text-muted desktop:text-footnote desktop:text-muted"
      >
        {m.privacy_crash_reports()}
      </h2>
      {#if asksEachTime}
        <p
          id={hintId}
          class="text-footnote text-muted touch:medium:order-last desktop:order-last"
        >
          {m.privacy_crash_reports_hint()}
        </p>
      {/if}
      {@render crashReportChoice()}
    </section>
  {/if}
</SettingsGround>
