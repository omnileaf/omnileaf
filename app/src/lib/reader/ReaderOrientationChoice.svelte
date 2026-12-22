<script lang="ts">
  import { m } from "#lib/paraglide/messages.js";

  import type {
    ReaderOrientation,
    ReaderOrientationChoice,
  } from "./reader-orientation.svelte.ts";
  import SettingChoice from "./SettingChoice.svelte";

  let { orientation }: { orientation: ReaderOrientation } = $props();
</script>

{#if orientation.isSupported}
  <SettingChoice
    control="pills"
    label={m.reader_orientation()}
    choices={[
      { value: "followDevice", label: m.reader_orientation_system() },
      { value: "portrait", label: m.reader_orientation_portrait() },
      { value: "landscape", label: m.reader_orientation_landscape() },
    ]}
    chosen={orientation.pending ?? orientation.applied}
    onChoose={(choice: ReaderOrientationChoice) => {
      orientation.choose(choice);
    }}
  >
    {#if orientation.pending !== undefined}
      <p role="status" class="text-caption text-muted">
        {m.reader_orientation_changing()}
      </p>
    {:else if orientation.failed}
      <p role="alert" class="text-caption text-danger">
        {m.reader_orientation_failed()}
      </p>
    {/if}
  </SettingChoice>
{:else if orientation.failed}
  <p role="alert" class="text-caption text-danger">
    {m.reader_orientation_failed()}
  </p>
{/if}
