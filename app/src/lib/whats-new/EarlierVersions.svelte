<script lang="ts">
  import { Sparkles } from "@lucide/svelte";

  import { resolve } from "$app/paths";
  import { CurrentAboutLook } from "#lib/about/about-look.svelte.ts";
  import AboutLinkRow from "#lib/about/AboutLinkRow.svelte";
  import { ROW_LISTS } from "#lib/about/look.ts";
  import type { VersionNotes } from "#lib/ipc/bindings.ts";
  import {
    currentPlatform,
    type Interface,
    interfaceOf,
  } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { FLUSH_LIST_HEADING } from "#lib/settings/android-flush-look.ts";
  import { IOS_GROUP_HEADING } from "#lib/settings/ios-group-look.ts";

  import { earlierVersions } from "./earlier-version-line.ts";
  import { NOTES_CARD, NOTES_CARD_HEADING } from "./notes-card-look.ts";

  let { earlier }: { earlier: readonly VersionNotes[] } = $props();

  const HEADINGS = {
    ios: `mbe-sm ${IOS_GROUP_HEADING}`,
    android: FLUSH_LIST_HEADING,
    desktop: NOTES_CARD_HEADING,
  } satisfies Record<Interface, string>;

  const ui = interfaceOf(currentPlatform());
  const headingId = $props.id();
  const aboutLook = new CurrentAboutLook();
  const versions = $derived(earlierVersions(earlier));
</script>

<section
  data-settings-group
  aria-labelledby={headingId}
  class={[ui === "desktop" && NOTES_CARD]}
>
  <h2 id={headingId} class={HEADINGS[ui]}>
    {m.whats_new_earlier()}
  </h2>
  <ul
    class={ui === "desktop"
      ? "divide-y divide-border"
      : ROW_LISTS[aboutLook.current]}
  >
    {#each versions as { notes, line } (notes.version)}
      <AboutLinkRow
        href={resolve("/(app)/settings/about/whats-new/[version]", {
          version: notes.version,
        })}
        icon={Sparkles}
        iconName="sparkles"
        label={notes.version}
        hint={line}
        look={aboutLook.current}
        class="linux:px-xl"
      />
    {/each}
  </ul>
</section>
