<script lang="ts">
  import {
    Bell,
    Camera,
    ExternalLink,
    Folder,
    Settings,
    Wifi,
  } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { commands, type NotificationAccess } from "#lib/ipc/bindings.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import type { Glyph } from "#lib/page/glyph.ts";
  import { PLATED_LIST } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    foldersDescription,
    foldersState,
    notificationsRow,
    type PermissionState,
    systemSettingsLabel,
  } from "#lib/permissions/permissions.ts";
  import { FLUSH_LIST, FLUSH_NOTE } from "#lib/settings/android-flush-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import { openSettingsOrWarn } from "#lib/settings/open-settings.ts";

  import type { PageProps } from "./$types";

  interface PermissionRow {
    readonly icon: Glyph;
    readonly iconName: IconName;
    readonly label: string;
    readonly description: string | undefined;
    readonly state: PermissionState | undefined;
  }

  const ICON_SIZE = 18;
  const PHONE_ICON_SIZE = 24;
  const STATE_LABELS = {
    allowed: m.permissions_allowed,
    notAsked: m.permissions_not_asked,
    notAllowed: m.permissions_not_allowed,
  } satisfies Record<PermissionState, () => string>;
  const ROW =
    "flex flex-wrap items-center gap-md py-sm ps-lg pe-md min-block-phone-row touch:medium:ps-list-row desktop:ps-list-row desktop:min-block-settings-row";
  const ANDROID_ROW =
    "flex items-start gap-native-row-gap py-md ps-native-row-start pe-native-row-end min-block-native-row-two";
  /** Puts a permission's state under its words where large text leaves no room beside them. */
  const ANDROID_WORDS =
    "flex grow flex-wrap gap-x-native-row-gap self-stretch min-inline-none";
  const ANDROID_PHONE_ROW =
    "flex items-center gap-native-row-gap py-native-row-block ps-native-row-start pe-native-row-end min-block-native-row-two";
  const ANDROID_LABEL = "font-regular tracking-native-row-title";
  const ANDROID_LINE = "text-native-row-subtitle text-muted";
  const TILE =
    "flex shrink-0 items-center justify-center rounded-tile border border-border bg-card block-entry-tile inline-entry-tile android:border-0 android:bg-transparent android:text-muted";

  let { data }: PageProps = $props();

  const android = androidListLook();
  const phone = new AndroidPhone();
  const notices = getNotices();
  let access: NotificationAccess | undefined = $state();

  async function readAccess(): Promise<void> {
    const read = await commands.notificationAccess();
    if (read.status === "error") {
      reportError(read.error);
      return;
    }
    access = read.data;
  }

  onMount(() => {
    if (data.appInfo.platform === "android") {
      void readAccess();
    }
  });
  const rowLook = $derived(
    phone.isOn ? ANDROID_PHONE_ROW : android.isOn ? ANDROID_ROW : ROW,
  );
  const settingsLabel = $derived(systemSettingsLabel(data.appInfo.platform));
  const commonRows: readonly PermissionRow[] = $derived([
    {
      icon: Folder,
      iconName: "folder",
      label: m.permissions_folders(),
      description: foldersDescription(data.folderCount),
      state: foldersState(data.folderCount),
    },
    {
      icon: Bell,
      iconName: "bell",
      label: m.permissions_notifications(),
      ...notificationsRow(data.appInfo, access),
    },
  ]);
  const additionalRows: readonly PermissionRow[] = $derived([
    {
      icon: Wifi,
      iconName: "wifi",
      label: m.permissions_local_network(),
      description: m.permissions_local_network_help(),
      state: "notAsked",
    },
    {
      icon: Camera,
      iconName: "camera",
      label: m.permissions_camera(),
      description: m.permissions_camera_help(),
      state: "notAsked",
    },
  ]);
  const rows = $derived(
    data.appInfo.platform === "android" || data.appInfo.platform === "ios"
      ? commonRows
      : [...commonRows, ...additionalRows],
  );

  function openSystemSettings(): Promise<void> {
    return openSettingsOrWarn(
      commands.openSystemSettings,
      notices,
      m.permissions_open_failed(),
    );
  }
</script>

{#snippet wordsAndState(row: (typeof rows)[number])}
  <span
    class={[
      "flex grow basis-permission-reason flex-col",
      android.isOn ? "min-inline-none" : "gap-2xs",
    ]}
  >
    <span
      class={[
        "desktop:text-callout",
        android.isOn ? ANDROID_LABEL : ["font-semibold", IOS_ROW_TITLE_TYPE],
      ]}
    >
      {row.label}
    </span>
    {#if row.description !== undefined}
      <span
        class={[
          "text-muted",
          android.isOn ? ANDROID_LINE : ["text-detail", IOS_ROW_SUBTITLE_TYPE],
        ]}
      >
        {row.description}
      </span>
    {/if}
  </span>
  {#if row.state !== undefined}
    {#if android.isOn}
      <span
        data-slot="state"
        class={[
          "shrink-0 font-medium tracking-native-row-title",
          phone.isOn ? "self-center text-overline" : "text-caption",
          row.state === "allowed" ? "text-accent" : "text-muted",
        ]}
      >
        {STATE_LABELS[row.state]()}
      </span>
    {:else}
      <Badge look="outline" class="shrink-0 bg-card">
        {STATE_LABELS[row.state]()}
      </Badge>
    {/if}
  {/if}
{/snippet}

{#snippet systemSettingsRow(label: string)}
  <li>
    {#if phone.isOn}
      <button
        type="button"
        class="flex items-center gap-lg ps-lg pe-xl text-start transition-control inline-full min-block-native-row hover:bg-hover active:bg-pressed"
        onclick={openSystemSettings}
      >
        <Icon
          name="settings"
          size={PHONE_ICON_SIZE}
          class="shrink-0 text-muted"
        />
        <span class={["flex-1", ROW_TITLE_TYPE]}>{label}</span>
        <Icon
          name="external-link"
          size={PHONE_ICON_SIZE}
          class="shrink-0 text-muted"
        />
      </button>
    {:else}
      <button
        type="button"
        class={[
          ROW,
          "text-start transition-control inline-full hover:bg-hover active:bg-pressed",
        ]}
        onclick={openSystemSettings}
      >
        <span aria-hidden="true" class={TILE}>
          <Settings size={ICON_SIZE} />
        </span>
        <span
          class={[
            "grow basis-permission-reason font-semibold android:font-regular desktop:text-callout",
            IOS_ROW_TITLE_TYPE,
          ]}
        >
          {label}
        </span>
        <ExternalLink
          size={ICON_SIZE}
          aria-hidden="true"
          class="shrink-0 text-muted"
        />
      </button>
    {/if}
  </li>
{/snippet}

<SectionHeading
  title={m.permissions_title()}
  parent={{ route: "/(app)/settings/privacy", title: m.privacy_title() }}
/>
<div
  class="mbs-pane-gap flex flex-col gap-sm android:mbs-none android:gap-none"
>
  <p class={android.isOn ? FLUSH_NOTE : "text-detail text-muted"}>
    {m.permissions_intro()}
  </p>
  <ul
    data-settings-group
    aria-label={m.permissions_title()}
    class={android.isOn ? FLUSH_LIST : ["rounded-list", PLATED_LIST]}
  >
    {#each rows as row (row.label)}
      <li class={rowLook}>
        {#if android.isOn}
          <Icon
            name={row.iconName}
            class={["shrink-0", phone.isOn && "text-muted"]}
          />
        {:else}
          <span aria-hidden="true" class={TILE}>
            <row.icon size={ICON_SIZE} />
          </span>
        {/if}
        {#if android.isOn}
          <span
            class={[ANDROID_WORDS, phone.isOn ? "items-center" : "items-start"]}
          >
            {@render wordsAndState(row)}
          </span>
        {:else}
          {@render wordsAndState(row)}
        {/if}
      </li>
    {/each}
    {#if !android.isOn && settingsLabel !== undefined}
      {@render systemSettingsRow(settingsLabel)}
    {/if}
  </ul>
  {#if android.isOn && settingsLabel !== undefined}
    <ul data-settings-group class={FLUSH_LIST}>
      {@render systemSettingsRow(settingsLabel)}
    </ul>
  {/if}
</div>
