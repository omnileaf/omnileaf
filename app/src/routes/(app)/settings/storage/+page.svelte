<script lang="ts">
  import { onMount } from "svelte";

  import { resolve } from "$app/paths";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    Item,
    ItemChevron,
    ItemContent,
    ItemTitle,
  } from "#lib/components/ui/item/index.ts";

  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { CARD_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { FLUSH_BLEED, FLUSH_LIST } from "#lib/settings/android-flush-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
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
  const phone = new AndroidPhone();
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

<SectionHeading title={m.storage_title()} />
{#if storage.use !== undefined}
  <div
    class="mbs-pane-gap flex flex-col gap-pane-gap android:mbs-none android:gap-none"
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
          ? "text-native-row-subtitle/native-row-subtitle font-medium"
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
      <div class={["flex flex-col", !android.isOn && "divide-y divide-border"]}>
        <CacheRow
          title={m.storage_cached_pages()}
          detail={m.storage_cached_pages_size({
            size: formatBytes(storage.use.cachedPagesBytes),
          })}
          isClearing={storage.clearing !== undefined}
          onClear={() => {
            void storage.clear("cachedPages");
          }}
        />
        <CacheRow
          title={m.storage_covers()}
          detail={formatBytes(storage.use.coversBytes)}
          isClearing={storage.clearing !== undefined}
          onClear={() => {
            void storage.clear("covers");
          }}
        />
      </div>
      <p
        class={[
          "px-lg text-muted max-inline-prose",
          android.isOn
            ? "pbs-sm pbe-lg text-native-row-subtitle/native-row-subtitle"
            : "pbe-md text-detail",
        ]}
      >
        {m.storage_runs_low()}
      </p>
    </section>
  </div>
{/if}

{#if android.isOn}
  <ul data-settings-group class={FLUSH_LIST}>
    <li>
      <Item look="row">
        {#snippet child({ props })}
          <a href={resolve("/(app)/settings/storage/backup")} {...props}>
            <Icon
              name="hard-drive"
              class="shrink-0 android:max-medium:text-muted"
            />
            <ItemContent>
              <ItemTitle>{m.library_backup_title()}</ItemTitle>
            </ItemContent>
            {#if phone.isOn}
              <ItemChevron shownOn="everywhere" />
            {/if}
          </a>
        {/snippet}
      </Item>
    </li>
  </ul>
{/if}
