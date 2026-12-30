<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";

  import { LOCK_DELAYS } from "#lib/app-lock/app-lock.ts";
  import AppLockNote from "#lib/app-lock/AppLockNote.svelte";
  import {
    APP_LOCK_CHANGES,
    AppLockSetting,
  } from "#lib/app-lock/app-lock-setting.svelte.ts";
  import type { LockAfter } from "#lib/ipc/bindings.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { MAY_LAPSE, noticeFailureOf } from "#lib/notices/notice-failure.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { phoneOrTablet } from "#lib/page/this-device.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import DependentSettings from "#lib/settings/DependentSettings.svelte";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import SettingRadios from "#lib/settings/SettingRadios.svelte";
  import {
    ANDROID_CARD_SWITCH,
    ANDROID_SWITCH_CARD,
    CARD_SWITCH,
    SWITCH_CARD,
  } from "#lib/settings/setting-row-look.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const notices = getNotices();
  const android = androidListLook();
  const isIos = currentPlatform() === "ios";
  const phone = new AndroidPhone();
  const setting = $derived(
    new AppLockSetting(data.appLock, APP_LOCK_CHANGES, {
      onFailure: (error) => {
        noticeFailureOf(notices, error, m.app_lock_change_failed(), MAY_LAPSE);
      },
      onNoScreenLock: () => {
        notices.show({
          tone: "warning",
          icon: CircleAlert,
          title: phoneOrTablet(
            m.app_lock_no_screen_lock,
            m.app_lock_no_screen_lock_tablet,
          ),
          body: m.app_lock_no_screen_lock_body(),
          mayLapse: true,
        });
      },
    }),
  );

  const lock = $derived(setting.lock);
</script>

{#snippet lockSwitch()}
  <SettingSwitch
    class={android.isOn ? ANDROID_CARD_SWITCH : isIos ? "" : CARD_SWITCH}
    label={m.app_lock_switch()}
    isOn={lock.isOn}
    disabled={setting.isAsking}
    onToggle={() => {
      void (lock.isOn
        ? setting.turnOff()
        : setting.turnOn(m.app_lock_confirm_title()));
    }}
  />
{/snippet}

<SettingsGround>
  <SectionHeading
    title={m.app_lock_title()}
    parent={{ route: "/(app)/settings/privacy", title: m.privacy_title() }}
  />
  <div
    class={[
      "mbs-pane-gap flex flex-col ios:max-medium:mbs-sm android:mbs-none",
      !android.isOn && "gap-xl",
    ]}
  >
    <AppLockNote />
    {#if isIos}
      <IosGroup>{@render lockSwitch()}</IosGroup>
    {:else}
      <section
        data-settings-end={phone.isOn ? "" : undefined}
        class={android.isOn ? ANDROID_SWITCH_CARD : SWITCH_CARD}
      >
        <div
          role={android.isOn ? "list" : undefined}
          class={android.isOn ? "flex flex-col" : "contents"}
        >
          <div
            role={android.isOn ? "listitem" : undefined}
            class={android.isOn ? "flex flex-col" : "contents"}
          >
            {@render lockSwitch()}
          </div>
        </div>
      </section>
    {/if}
    <DependentSettings isShown={lock.isOn}>
      <div
        data-settings-group={phone.isOn ? "" : undefined}
        class={[android.isOn && "pbs-md"]}
      >
        <SettingRadios
          title={m.app_lock_start()}
          options={LOCK_DELAYS}
          labels={{
            immediately: m.app_lock_immediately(),
            oneMinute: m.app_lock_start_one_minute(),
            fiveMinutes: m.app_lock_start_five_minutes(),
            thirtyMinutes: m.app_lock_start_thirty_minutes(),
          }}
          chosen={lock.lockAfter}
          onChoose={(lockAfter: LockAfter) => {
            void setting.chooseLockAfter(lockAfter);
          }}
        />
      </div>
    </DependentSettings>
  </div>
</SettingsGround>
