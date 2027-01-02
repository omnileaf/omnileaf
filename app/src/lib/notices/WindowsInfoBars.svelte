<script lang="ts">
  import { Portal } from "bits-ui";
  import { getAllContexts } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import type { Theme } from "#lib/appearance/theme.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { shortcut } from "#lib/shortcut.ts";

  import type { NoticeRegion } from "./notice-region.svelte";
  import { MARKS_NOTICE_REGION } from "./notice-taps";
  import type { Notices, Politeness, ShownNotice } from "./notices";
  import { pageNoticeSlot } from "./page-notice-slot.svelte";
  import { scrollsWhenTall } from "./tall-notice";
  import { readsToastRooms } from "./toast-room";

  const SHOWN_AT_ONCE = 3;
  const JUMP_KEY = "F6";
  const POLITENESS_ORDER = [
    "assertive",
    "polite",
  ] as const satisfies readonly Politeness[];

  let {
    notices,
    region,
    theme,
  }: { notices: Notices; region: NoticeRegion; theme: Theme } = $props();

  const context = getAllContexts<Map<unknown, unknown>>();
  const slot = $derived(pageNoticeSlot.element);
  const visibleIds = $derived(
    new Set(notices.onScreen.slice(0, SHOWN_AT_ONCE).map(({ id }) => id)),
  );

  function barsAnnounced(politeness: Politeness): ShownNotice[] {
    return notices.onScreen.filter((bar) => bar.politeness === politeness);
  }

  function contentOf(bar: ShownNotice): Attachment<HTMLElement> {
    return (target) => bar.mountInto(target, context);
  }

  function jumpToNotices(): void {
    region.element?.focus();
  }
</script>

<svelte:window {@attach shortcut({ key: JUMP_KEY, run: jumpToNotices })} />

<Portal to={slot ?? "body"} disabled={slot === undefined}>
  <section
    {@attach region.watches}
    {@attach readsToastRooms}
    {@attach slot === undefined && scrollsWhenTall}
    aria-label={m.notice_region()}
    aria-keyshortcuts={JUMP_KEY}
    tabindex="-1"
    data-theme={theme}
    data-floating={slot === undefined || undefined}
    {...MARKS_NOTICE_REGION}
    class="group/info-bars flex flex-col focus-visible:focus-ring data-floating:pointer-events-auto data-floating:fixed data-floating:inset-x-sm data-floating:inset-bs-floating-info-bars data-floating:z-notice data-floating:max-block-floating-info-bars data-floating:data-scrolls:overflow-y-auto data-floating:data-scrolls:overscroll-contain"
  >
    {#each POLITENESS_ORDER as politeness (politeness)}
      <div
        aria-live={politeness}
        aria-relevant="additions text"
        aria-atomic="false"
        class="flex flex-col"
      >
        {#each barsAnnounced(politeness) as bar (bar.id)}
          <div
            data-info-bar
            hidden={!visibleIds.has(bar.id)}
            class="mbe-md group-data-floating/info-bars:mbe-sm"
            {@attach contentOf(bar)}
          ></div>
        {/each}
      </div>
    {/each}
  </section>
</Portal>
