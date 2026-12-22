<script lang="ts">
  import { tick } from "svelte";
  import { m } from "#lib/paraglide/messages.js";

  import type {
    ReaderOrientation,
    ReaderOrientationChoice,
  } from "./reader-orientation.svelte.ts";
  import SettingChoice from "./SettingChoice.svelte";

  let { orientation }: { orientation: ReaderOrientation } = $props();
  let field: HTMLDivElement | undefined = $state();

  $effect.pre(() => {
    const supported = orientation.isSupported;
    const focused = document.activeElement;
    const container = field;
    if (!container?.contains(focused)) {
      return;
    }

    void tick().then(() => {
      if (orientation.isSupported !== supported || focused?.isConnected) {
        return;
      }
      const selector = supported
        ? '[role="radio"][aria-checked="true"]'
        : '[role="status"]';
      container
        .querySelector<HTMLElement>(selector)
        ?.focus({ preventScroll: true });
    });
  });
</script>

<div bind:this={field} data-reader-orientation>
  {#if orientation.isSupported}
    <SettingChoice
      control="pills"
      label={m.reader_orientation()}
      note={m.reader_orientation_help()}
      noteClass="text-caption text-muted"
      choices={[
        { value: "followDevice", label: m.reader_orientation_system() },
        { value: "portrait", label: m.reader_orientation_portrait() },
        { value: "landscape", label: m.reader_orientation_landscape() },
      ]}
      chosen={orientation.pending ?? orientation.accepted}
      onChoose={(choice: ReaderOrientationChoice) => {
        orientation.choose(choice);
      }}
    >
      <p role="status" class="text-caption text-muted empty:sr-only">
        {orientation.pending === undefined
          ? ""
          : m.reader_orientation_changing()}
      </p>
      {#if orientation.failed}
        <p role="alert" class="text-caption text-danger">
          {m.reader_orientation_failed()}
        </p>
      {/if}
    </SettingChoice>
  {:else if orientation.becameUnavailable}
    <p role="status" tabindex="-1" class="text-caption text-muted">
      {m.reader_orientation_unavailable()}
    </p>
  {/if}
</div>
