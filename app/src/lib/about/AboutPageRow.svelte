<script lang="ts">
  import type { IconName } from "#lib/icons/names.ts";
  import type { Glyph } from "#lib/page/glyph.ts";
  import type { SettingsPage } from "#lib/settings/sections.ts";
  import { settingsHref } from "#lib/settings/settings-href.ts";

  import AboutLinkRow from "./AboutLinkRow.svelte";
  import type { AboutLook } from "./look";

  let {
    route,
    ...row
  }: {
    route: SettingsPage;
    icon: Glyph;
    iconName: IconName;
    label: string;
    hint?: string | undefined;
    look: AboutLook;
  } = $props();
</script>

<AboutLinkRow href={settingsHref(route)} {...row} />
