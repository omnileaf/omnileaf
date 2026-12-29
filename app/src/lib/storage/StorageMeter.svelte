<script lang="ts">
  import type { StorageUse } from "#lib/ipc/bindings.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { formatBytes } from "./bytes";

  const WHOLE = 100;

  let { used }: { used: StorageUse } = $props();

  function share(bytes: number): number {
    return used.totalBytes === 0 ? 0 : (bytes / used.totalBytes) * WHOLE;
  }

  const android = androidListLook();
  const phone = new AndroidPhone();
  const isIos = currentPlatform() === "ios";
  const omnileafTone = $derived(
    android.isOn || isIos ? "bg-accent" : "bg-foreground",
  );

  function shows(bytes: number): boolean {
    return !phone.isOn || bytes > 0;
  }

  const othersBytes = $derived(
    Math.max(0, used.totalBytes - used.freeBytes - used.omnileafBytes),
  );
</script>

<div
  role="meter"
  aria-label={m.storage_space_used()}
  aria-valuemin={0}
  aria-valuemax={WHOLE}
  aria-valuenow={Math.round(share(used.totalBytes - used.freeBytes))}
  aria-valuetext={m.storage_free_of_total({
    free: formatBytes(used.freeBytes),
    total: formatBytes(used.totalBytes),
  })}
  class={[
    "flex overflow-hidden rounded-full",
    android.isOn
      ? "gap-xs block-sm"
      : isIos
        ? "gap-2xs bg-native-button-secondary block-sm"
        : "bg-chip block-md",
  ]}
>
  {#if shows(used.omnileafBytes)}
    <span
      class={[
        omnileafTone,
        android.isOn && "rounded-full",
        phone.isOn && "min-inline-xs",
      ]}
      style:inline-size="{share(used.omnileafBytes)}%"
    ></span>
  {/if}
  {#if shows(othersBytes)}
    <span
      class={[
        "bg-muted",
        android.isOn && "rounded-full",
        phone.isOn && "min-inline-xs",
      ]}
      style:inline-size="{share(othersBytes)}%"
    ></span>
  {/if}
  {#if android.isOn && shows(used.freeBytes)}
    <span class={["flex-1 rounded-full bg-chip", phone.isOn && "min-inline-xs"]}
    ></span>
  {/if}
</div>
<ul
  class={[
    "flex flex-wrap items-center",
    android.isOn
      ? "gap-x-lg gap-y-sm text-native-row-subtitle text-muted"
      : isIos
        ? "gap-x-lg gap-y-xs text-footnote text-muted"
        : "gap-x-md gap-y-2xs text-label",
  ]}
>
  <li class={["flex items-center", android.isOn ? "gap-sm" : "gap-xs"]}>
    <span
      aria-hidden="true"
      class={["rounded-full block-sm inline-sm", omnileafTone]}
    ></span>
    {m.storage_omnileaf({ size: formatBytes(used.omnileafBytes) })}
  </li>
  <li class={["flex items-center", android.isOn ? "gap-sm" : "gap-xs"]}>
    <span aria-hidden="true" class="rounded-full bg-muted block-sm inline-sm"
    ></span>
    {m.storage_everything_else()}
  </li>
  <li
    class={[
      "text-muted",
      android.isOn && "flex items-center gap-sm",
      isIos && "flex items-center gap-xs",
    ]}
  >
    {#if isIos}
      <span
        aria-hidden="true"
        class="rounded-full border border-muted bg-native-button-secondary block-sm inline-sm"
      ></span>
    {:else if android.isOn}
      <span
        aria-hidden="true"
        class={[
          "rounded-full border bg-chip block-sm inline-sm",
          phone.isOn ? "border-native-button-outline-edge" : "border-border",
        ]}
      ></span>
    {/if}
    {m.storage_free({ size: formatBytes(used.freeBytes) })}
  </li>
</ul>
