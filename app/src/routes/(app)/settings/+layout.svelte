<script lang="ts">
  import { resolve } from "$app/paths";
  import { page } from "$app/state";
  import { OffersBackups } from "#lib/backups/offers-backups.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getNeedsAttention } from "#lib/problems/needs-attention.svelte.ts";
  import NeedsAttentionCard from "#lib/problems/NeedsAttentionCard.svelte";
  import { drawAndroidListsWith } from "#lib/settings/android-list-look.svelte.ts";
  import { pagesListLook } from "#lib/settings/pages-list-look.ts";
  import { showsSectionsBeside } from "#lib/settings/panes.ts";
  import {
    SETTINGS_SECTIONS,
    sectionCurrent,
    sectionsShown,
  } from "#lib/settings/sections.ts";

  import type { LayoutProps } from "./$types";

  let { children }: LayoutProps = $props();

  const ICON_SIZE = 18;
  const FILLED = { fill: "currentColor" };

  const platform = currentPlatform();
  const isTouch = !isPointer(platform);
  const look = pagesListLook(platform);
  const androidLists = { isOn: platform === "android" };
  const offersBackups = new OffersBackups();
  drawAndroidListsWith(androidLists);
  const width = new WindowWidth();
  const needsAttention = getNeedsAttention();
  const listsProblems = $derived(
    look.problems !== undefined &&
      showsSectionsBeside(width.current) &&
      needsAttention.problems.length > 0,
  );
</script>

<div
  class="flex flex-1 flex-col two-pane:-mx-gutter two-pane:-mbs-page-top two-pane:-mbe-page-bottom two-pane:flex-row"
>
  <div class={look.sidebar}>
    {#if look.caption !== undefined}
      <p class={look.caption}>
        {m.settings_title()}
      </p>
    {/if}
    {#if listsProblems}
      <div class={look.problems}>
        <NeedsAttentionCard
          isBesideSections
          count={needsAttention.problems.length}
          onOpen={() => {
            needsAttention.show();
          }}
        />
      </div>
    {/if}
    <nav aria-label={m.settings_sections_label()} class={look.nav}>
      <ul class={look.list}>
        {#each sectionsShown(SETTINGS_SECTIONS, isTouch, offersBackups.isOn) as section (section.route)}
          {const current = $derived(
            sectionCurrent(page.url.pathname, resolve(section.route)),
          )}
          <li>
            <a
              href={resolve(section.route)}
              aria-current={current}
              class={[
                look.row,
                current !== undefined ? look.rowOpen : look.rowIdle,
              ]}
            >
              <section.icon
                size={ICON_SIZE}
                {...androidLists.isOn && current !== undefined ? FILLED : {}}
                class={[look.icon, current === undefined && look.iconIdle]}
              />
              <span
                data-label={section.label()}
                class="room-for-bold-label min-inline-none"
              >
                {section.label()}
              </span>
            </a>
          </li>
        {/each}
      </ul>
    </nav>
  </div>
  <div
    class="flex flex-1 flex-col min-inline-none two-pane:px-pane two-pane:pbs-page-top two-pane:pbe-xl android:two-pane:overflow-x-clip android:two-pane:ps-page-start android:two-pane:pe-page-end"
  >
    <div class={["flex flex-1 flex-col", look.page]}>
      {@render children()}
    </div>
  </div>
</div>
