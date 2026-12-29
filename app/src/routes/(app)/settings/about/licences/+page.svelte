<script lang="ts">
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { groupByLicence } from "#lib/licences/licences.ts";
  import LicenceGroupList from "#lib/licences/LicenceGroupList.svelte";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { isPhone } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";
  import { FLUSH_NOTE } from "#lib/settings/android-flush-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const width = new WindowWidth();
  const android = androidListLook();
  const phone = new AndroidPhone();
  const look = $derived(
    isPhone(data.appInfo.platform, width.current) ? "phone" : "pane",
  );
  const groups = $derived(
    groupByLicence(data.packages, new Intl.Collator(getLocale())),
  );
</script>

<SettingsGround>
  <SectionHeading
    title={m.about_licences()}
    parent={{ route: "/(app)/settings/about", title: m.about_title() }}
  />
  <div
    class={[
      "mbs-pane-gap flex flex-col ios:max-medium:mbs-sm android:mbs-none two-pane:max-inline-section",
      phone.isOn ? "gap-none" : "gap-sm ios-grouped:gap-xl",
    ]}
  >
    <p
      class={[
        android.isOn ? FLUSH_NOTE : "text-detail text-muted",
        "ios-grouped:px-lg ios-grouped:text-footnote",
      ]}
    >
      {m.licences_intro()}
    </p>
    <div class={["flex flex-col", !android.isOn && "gap-xl"]}>
      {#each groups as group (group.name)}
        <LicenceGroupList {group} {look} />
      {/each}
    </div>
  </div>
</SettingsGround>
