<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";
  import { TAP_ZONE_NAMES } from "#lib/reader/reader-names.ts";
  import {
    readerDefaults,
    TAP_ZONES,
    type TapZones,
  } from "#lib/reader/reader-settings.svelte.ts";
  import { fixedTapZones } from "#lib/reader/tap-zones.ts";
  import TapGuideReplay from "#lib/reader/TapGuideReplay.svelte";
  import TapGuideSwitch from "#lib/reader/TapGuideSwitch.svelte";
  import TapZoneSettings from "#lib/reader/TapZoneSettings.svelte";
  import ChoicePage from "#lib/settings/ChoicePage.svelte";
  import { IOS_BARE_ROW } from "#lib/settings/ios-group-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";

  const defaults = readerDefaults();
  const labels = {
    edges: TAP_ZONE_NAMES.edges(),
    lShape: TAP_ZONE_NAMES.lShape(),
    leftHand: TAP_ZONE_NAMES.leftHand(),
    rightHand: TAP_ZONE_NAMES.rightHand(),
    custom: TAP_ZONE_NAMES.custom(),
    off: TAP_ZONE_NAMES.off(),
  } satisfies Record<TapZones, string>;
  const hasMapping = $derived(
    fixedTapZones(defaults.look.tapZones, defaults.look.customTapZones) !==
      undefined,
  );
</script>

<ChoicePage
  title={m.reader_tap_zones()}
  parent={{ route: "/(app)/settings/reading", title: m.reading_title() }}
  options={TAP_ZONES}
  {labels}
  chosen={defaults.look.tapZones}
  onChoose={(zones: TapZones) => {
    defaults.change("tapZones", zones);
  }}
>
  {#if hasMapping}
    <IosGroup>
      <div class={IOS_BARE_ROW}>
        <TapZoneSettings settings={defaults} isChosenElsewhere />
      </div>
    </IosGroup>
  {/if}
  <IosGroup><TapGuideSwitch /></IosGroup>
  <IosGroup><TapGuideReplay labelClass="text-accent" /></IosGroup>
</ChoicePage>
