<script lang="ts">
  import { ChevronDown, ChevronRight } from "@lucide/svelte";
  import { tick } from "svelte";

  import { resolve } from "$app/paths";
  import { type AboutLook, ROW_ICON_SIZES } from "#lib/about/look.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { TallCardShadow } from "#lib/components/ui/card/index.ts";
  import {
    IOS_ROW_TITLE_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { GROUP_PLATE } from "#lib/page/plates.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    FLUSH_HEADING,
    FLUSH_LIST,
  } from "#lib/settings/android-flush-look.ts";

  import {
    IOS_GROUP,
    IOS_GROUP_HEADING,
    IOS_PLATE,
    IOS_PRESSED_ROW,
    IOS_ROW,
  } from "#lib/settings/ios-group-look.ts";

  import type { LicenceGroup } from "./licences";

  const PREVIEW_SIZE = 3;

  const PHONE_ROW = "gap-sm ps-lg pe-md min-block-touch-target";
  const ANDROID_PHONE_ROW = "gap-sm ps-lg pe-xl min-block-native-row";

  const ROWS = {
    phone: PHONE_ROW,
    android: PHONE_ROW,
    pane: "gap-md ps-list-row pe-md text-label min-block-touch-target desktop:min-block-settings-row",
  } satisfies Record<AboutLook, string>;

  let { group, look }: { group: LicenceGroup; look: AboutLook } = $props();

  const headingId = $props.id();
  const android = androidListLook();
  const ios = new IosPhone();
  const isIos = currentPlatform() === "ios";
  const textScale = new TextScale();
  const wrapsNames = $derived(ios.isOn && textScale.isLarge);
  const rowLook = $derived(android.isOn ? ANDROID_PHONE_ROW : ROWS[look]);

  let isExpanded = $state(false);
  const links: HTMLAnchorElement[] = $state([]);

  const shown = $derived(
    isExpanded ? group.packages : group.packages.slice(0, PREVIEW_SIZE),
  );
  const hasMore = $derived(shown.length < group.packages.length);

  async function showAll(): Promise<void> {
    isExpanded = true;
    await tick();
    links[PREVIEW_SIZE]?.focus();
  }
</script>

{#snippet packages(list: string)}
  <ul class={list}>
    {#each shown as licensed, index (licensed.key)}
      <li>
        <a
          bind:this={links[index]}
          href={resolve("/(app)/settings/about/licences/[...package]", {
            package: licensed.key,
          })}
          class={[
            "flex items-center transition-control hover:bg-hover active:bg-pressed",
            rowLook,
            IOS_ROW,
            IOS_PRESSED_ROW,
          ]}
        >
          <span
            class={[
              "flex-1",
              wrapsNames ? "py-xs wrap-anywhere min-inline-none" : "truncate",
              android.isOn
                ? ROW_TITLE_TYPE
                : ["font-medium", IOS_ROW_TITLE_TYPE],
            ]}
          >
            <bdi translate="no">{licensed.name}</bdi>
          </span>
          <ChevronRight
            size={ROW_ICON_SIZES[look]}
            class="shrink-0 text-muted rtl:-scale-x-100 android:hidden"
          />
        </a>
      </li>
    {/each}
    {#if hasMore}
      <li>
        <Button
          type="button"
          look="row"
          class={[
            "font-semibold text-accent inline-full",
            IOS_ROW_TITLE_TYPE,
            rowLook,
            IOS_ROW,
            IOS_PRESSED_ROW,
          ]}
          onclick={() => {
            void showAll();
          }}
        >
          <span class="flex-1">
            {m.licences_show_all({ count: group.packages.length })}
          </span>
          <ChevronDown size={ROW_ICON_SIZES[look]} class="shrink-0" />
        </Button>
      </li>
    {/if}
  </ul>
{/snippet}

{#if isIos}
  <section aria-labelledby={headingId} class={IOS_GROUP}>
    <h2 id={headingId} translate="no" class={IOS_GROUP_HEADING}>
      {group.name}
    </h2>
    {@render packages(IOS_PLATE)}
  </section>
{:else}
  <TallCardShadow rows={shown.length}>
    {#snippet children(shadow: string)}
      <section
        data-settings-group
        aria-labelledby={headingId}
        class={android.isOn
          ? FLUSH_LIST
          : [
              "flex flex-col overflow-hidden rounded-list border border-border bg-card linux:border-0",
              shadow,
              GROUP_PLATE,
            ]}
      >
        <h2
          id={headingId}
          translate="no"
          class={android.isOn
            ? FLUSH_HEADING
            : "px-lg pbs-md pbe-xs text-small font-semibold"}
        >
          {group.name}
        </h2>
        {@render packages(android.isOn ? "" : "divide-y divide-border")}
      </section>
    {/snippet}
  </TallCardShadow>
{/if}
