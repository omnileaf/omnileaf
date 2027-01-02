<script lang="ts">
  import { FileText } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { commands } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { ComicViewerChoice } from "./default-viewer.svelte.ts";
  import SwitchChoice from "./SwitchChoice.svelte";

  const choice = new ComicViewerChoice({
    read: commands.comicFilesDefaultViewer,
    make: commands.makeOmnileafTheComicViewer,
  });
  const help = $derived(
    currentPlatform() === "windows"
      ? m.first_launch_choices_open_files_windows_help()
      : m.first_launch_choices_open_files_help(),
  );

  function turnOn(isOn: boolean): void {
    if (isOn) {
      void choice.turnOn();
    }
  }

  onMount(() => {
    void choice.load();
  });
</script>

<SwitchChoice
  icon={FileText}
  label={m.first_launch_choices_open_files()}
  {help}
  isOn={choice.isOn}
  isLocked={choice.isOn}
  onTurn={turnOn}
  failure={choice.failed
    ? m.first_launch_choices_open_files_failed()
    : undefined}
/>
