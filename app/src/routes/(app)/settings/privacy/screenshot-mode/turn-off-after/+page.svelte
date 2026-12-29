<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import ChoicePage from "#lib/settings/ChoicePage.svelte";

  const WAITS = ["hour", "never"] as const;
  type Wait = (typeof WAITS)[number];

  const screenshotMode = getScreenshotMode();
  const labels = {
    hour: m.screenshot_mode_turn_off_hour(),
    never: m.screenshot_mode_turn_off_never(),
  } satisfies Record<Wait, string>;
</script>

<ChoicePage
  title={m.screenshot_mode_turn_off_after()}
  parent={{
    route: "/(app)/settings/privacy/screenshot-mode",
    title: m.screenshot_mode_title(),
  }}
  options={WAITS}
  {labels}
  chosen={screenshotMode.options.turnOffAfterAnHour ? "hour" : "never"}
  onChoose={(wait: Wait) => {
    screenshotMode.choose({
      option: "turnOffAfterAnHour",
      isChosen: wait === "hour",
    });
  }}
/>
