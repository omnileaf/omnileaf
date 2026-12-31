<script lang="ts">
  import { TabsList, TabsTrigger } from "#lib/components/ui/tabs/index.ts";
  import { TabLine } from "#lib/library/tab-line.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { stepIntoView } from "#lib/page/step-into-view.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { peeksAtNextTab } from "./peeking-tab.ts";
  import type { ReadingSettingsTabsLook } from "./reading-settings-look.ts";
  import {
    type ReadingSettingsTab,
    TAB_NAMES,
  } from "./reading-settings-tabs.ts";

  let {
    tabs,
    chosen,
    look,
    onPress,
  }: {
    tabs: readonly ReadingSettingsTab[];
    chosen: ReadingSettingsTab;
    look: ReadingSettingsTabsLook;
    onPress: (isPressed: boolean) => void;
  } = $props();

  const motion = new AndroidMotion("reader", new WindowWidth());
  const line = new TabLine();
  let row = $state<HTMLElement | null>(null);
  let followed: ReadingSettingsTab | undefined;

  function buttonOf(tab: ReadingSettingsTab): HTMLElement | null | undefined {
    return row?.querySelector<HTMLElement>(`[data-value="${tab}"]`);
  }

  $effect(() => {
    const tab = buttonOf(chosen);
    if (row && tab) {
      const left = followed === undefined ? undefined : buttonOf(followed);
      if (left && left !== tab) {
        if (motion.allowed === "moves") {
          line.slide(left, tab);
        } else {
          line.stop();
        }
      }
      followed = chosen;
      row.scrollBy({ left: stepIntoView(row, tab) });
    }
  });
</script>

<TabsList
  bind:ref={row}
  aria-label={m.reader_settings_tabs()}
  {@attach look.peeks === true ? peeksAtNextTab : undefined}
  class={look.list}
  onpointerdown={(event: PointerEvent) => {
    onPress(event.button === 0);
  }}
  onpointerup={() => {
    onPress(false);
  }}
  onpointercancel={() => {
    onPress(false);
  }}
>
  {#each tabs as tab (tab)}
    <TabsTrigger value={tab} class={look.trigger}>
      <span class={look.words} data-label={TAB_NAMES[tab]()}>
        {TAB_NAMES[tab]()}
      </span>
    </TabsTrigger>
  {/each}
</TabsList>
