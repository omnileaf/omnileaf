<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import EarlierVersions from "#lib/whats-new/EarlierVersions.svelte";
  import NotesSections from "#lib/whats-new/NotesSections.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<SettingsGround>
  <SectionHeading
    title={m.whats_new_title()}
    parent={{ route: "/(app)/settings/about", title: m.about_title() }}
  />
  <div
    class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm android:mbs-none android:gap-none two-pane:max-inline-section"
  >
    <NotesSections notes={data.installed} />
    {#if data.earlier.length > 0}
      <EarlierVersions earlier={data.earlier} />
    {/if}
  </div>
</SettingsGround>
