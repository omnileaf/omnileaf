<script lang="ts">
  import {
    getUndoSetting,
    UNDO_WINDOWS_SECONDS,
  } from "#lib/notices/undo-setting.svelte.ts";
  import ChoicePage from "#lib/settings/ChoicePage.svelte";
  import { m } from "#lib/paraglide/messages.js";

  const undo = getUndoSetting();
  const labels = Object.fromEntries(
    UNDO_WINDOWS_SECONDS.map((seconds) => [
      String(seconds),
      m.advanced_undo_seconds({ count: seconds }),
    ]),
  );
</script>

<ChoicePage
  title={m.advanced_keep_undo()}
  parent={{ route: "/(app)/settings/advanced", title: m.advanced_title() }}
  options={UNDO_WINDOWS_SECONDS.map(String)}
  {labels}
  chosen={String(undo.rules.windowSeconds)}
  onChoose={(choice: string) => {
    const chosen = UNDO_WINDOWS_SECONDS.find(
      (seconds) => String(seconds) === choice,
    );
    if (chosen !== undefined) {
      undo.choose({ windowSeconds: chosen });
    }
  }}
/>
