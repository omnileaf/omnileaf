<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import NotesSections from "#lib/whats-new/NotesSections.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<SettingsGround>
  <SectionHeading
    title={m.whats_new_in({ version: data.notes.version })}
    parent={{
      route: "/(app)/settings/about/whats-new",
      title: m.whats_new_title(),
    }}
  />
  <div
    class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm android:mbs-none android:gap-none two-pane:max-inline-section"
  >
    <NotesSections notes={data.notes} />
  </div>
</SettingsGround>
