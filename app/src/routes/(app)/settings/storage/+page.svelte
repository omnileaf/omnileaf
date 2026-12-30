<script lang="ts">
  import { onMount } from "svelte";

  import type { StorageUse } from "#lib/ipc/bindings.ts";
  import { FILTER_SETTING_LABEL_TYPE } from "#lib/library/filter-sheet-look.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { CARD_PLATE } from "#lib/page/plates.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { FLUSH_BLEED } from "#lib/settings/android-flush-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import { formatBytes } from "#lib/storage/bytes.ts";
  import CacheRow from "#lib/storage/CacheRow.svelte";
  import { type DeviceWord, deviceWordOf } from "#lib/storage/device.ts";
  import { getStorageCheck } from "#lib/storage/storage-check.svelte.ts";
  import StorageMeter from "#lib/storage/StorageMeter.svelte";

  import type { PageProps } from "./$types";

  const DEVICE_NAMES = {
    phone: m.storage_on_this_phone,
    tablet: m.storage_on_this_tablet,
    computer: m.storage_on_this_computer,
  } satisfies Record<DeviceWord, () => string>;
  const CARD = ["rounded-card border border-border bg-card", CARD_PLATE];
  const FLAT_CARD = "rounded-card";

  let { data }: PageProps = $props();

  const storage = getStorageCheck();
  const android = androidListLook();
  const isIos = currentPlatform() === "ios";
  const card = $derived(android.isOn ? FLAT_CARD : CARD);
  const bleed = $derived(android.isOn && FLUSH_BLEED);
  const width = new WindowWidth();
  const meterHeadingId = $props.id();

  const deviceName = $derived(
    DEVICE_NAMES[deviceWordOf(data.appInfo.platform, width.current)](),
  );

  onMount(() => {
    void storage.check();
  });
</script>

{#snippet caches(use: StorageUse)}
  <CacheRow
    title={m.storage_cached_pages()}
    detail={m.storage_cached_pages_size({
      size: formatBytes(use.cachedPagesBytes),
    })}
    isClearing={storage.clearing !== undefined}
    onClear={() => {
      void storage.clear("cachedPages");
    }}
  />
  <CacheRow
    title={m.storage_covers()}
    detail={formatBytes(use.coversBytes)}
    isClearing={storage.clearing !== undefined}
    onClear={() => {
      void storage.clear("covers");
    }}
  />
{/snippet}

<SettingsGround>
  <SectionHeading title={m.storage_title()} />
  {#if storage.use !== undefined && isIos}
    <div class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm">
      <IosGroup heading={deviceName} headingId={meterHeadingId}>
        <div class="flex flex-col gap-meter-legend p-lg">
          <StorageMeter used={storage.use} />
        </div>
      </IosGroup>
      <IosGroup note={m.storage_runs_low()}>
        {@render caches(storage.use)}
      </IosGroup>
    </div>
  {:else if storage.use !== undefined}
    <div
      class="mbs-pane-gap flex flex-col gap-pane-gap ios:max-medium:mbs-sm android:mbs-none android:gap-none"
    >
      <section
        data-settings-end
        aria-labelledby={meterHeadingId}
        class={[
          "flex flex-col",
          android.isOn ? "gap-md px-lg py-sm" : "gap-sm p-lg",
          card,
          bleed,
        ]}
      >
        <h2
          id={meterHeadingId}
          class={android.isOn
            ? FILTER_SETTING_LABEL_TYPE
            : "text-label font-semibold"}
        >
          {deviceName}
        </h2>
        <StorageMeter used={storage.use} />
      </section>
      <section
        data-settings-group
        class={["flex flex-col overflow-hidden", card, bleed]}
      >
        <div
          role={android.isOn ? "list" : undefined}
          class={["flex flex-col", !android.isOn && "divide-y divide-border"]}
        >
          {@render caches(storage.use)}
        </div>
        <p
          class={[
            "px-lg text-muted max-inline-prose",
            android.isOn
              ? "pbs-sm pbe-lg text-native-row-subtitle"
              : "pbe-md text-detail",
          ]}
        >
          {m.storage_runs_low()}
        </p>
      </section>
    </div>
  {/if}
</SettingsGround>
