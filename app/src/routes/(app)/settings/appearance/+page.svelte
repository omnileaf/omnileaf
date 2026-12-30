<script lang="ts">
  import AndroidColoursChoice from "#lib/appearance/AndroidColoursChoice.svelte";
  import ThemeChoice from "#lib/appearance/ThemeChoice.svelte";
  import { getThemeSetting } from "#lib/appearance/theme.svelte.ts";
  import WindowsAccentChoice from "#lib/appearance/WindowsAccentChoice.svelte";
  import { ThisDevice } from "#lib/page/this-device.svelte.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const device = new ThisDevice();
  const theme = getThemeSetting();
</script>

{#snippet systemHint()}
  {device.word === "phone"
    ? m.appearance_system_hint_phone()
    : m.appearance_system_hint()}
{/snippet}

<SettingsGround>
  <SectionHeading title={m.appearance_title()} />
  <ThemeChoice
    title={m.appearance_light_or_dark()}
    hint={systemHint}
    isHintShown={theme.preference === "system"}
    class="mbs-pane-gap ios:max-medium:mbs-sm android:mbs-none"
  />
  {#if data.appInfo.platform === "windows"}
    <WindowsAccentChoice class="mbs-pane-gap" />
  {/if}
  {#if data.appInfo.platform === "android"}
    <AndroidColoursChoice class="mbs-pane-gap android:mbs-none" />
  {/if}
</SettingsGround>
