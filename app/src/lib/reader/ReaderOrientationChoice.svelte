<script lang="ts">
  import { tick } from "svelte";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type {
    ReaderOrientation,
    ReaderOrientationChoice,
  } from "./reader-orientation.svelte.ts";
  import SettingChoice from "./SettingChoice.svelte";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import { SHEET_ROW_NOTE } from "./sheet-row-look.ts";

  let {
    orientation,
    control = "pills",
  }: {
    orientation: ReaderOrientation;
    control?: SettingChoiceControl;
  } = $props();
  const isRow = $derived(control === "rows");
  const isIphoneRow = $derived(isRow && currentPlatform() === "ios");
  const isShort = $derived(
    isIphoneRow || (isRow && currentPlatform() === "android"),
  );
  const help = $derived.by(() => {
    if (isIphoneRow) {
      return undefined;
    }
    return isShort
      ? m.reader_orientation_until_left()
      : m.reader_orientation_help();
  });
  const note = $derived(isRow ? SHEET_ROW_NOTE : "text-caption text-muted");
  const alert = $derived(
    isRow
      ? "pbe-sm text-detail text-danger ios:px-list-row"
      : "text-caption text-danger",
  );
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
        ? '[role="radio"][aria-checked="true"], [role="combobox"]'
        : '[role="status"]';
      container
        .querySelector<HTMLElement>(selector)
        ?.focus({ preventScroll: true });
    });
  });
</script>

<div
  bind:this={field}
  data-reader-orientation
  class={isIphoneRow ? "*:first:border-bs-0" : undefined}
>
  {#if orientation.isSupported}
    <SettingChoice
      {control}
      label={isShort ? m.reader_orientation_row() : m.reader_orientation()}
      note={help}
      noteClass={note}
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
      <p
        role="status"
        class={[note, isIphoneRow ? "sr-only" : "empty:sr-only"]}
      >
        {orientation.pending === undefined
          ? ""
          : m.reader_orientation_changing()}
      </p>
      {#if orientation.failed}
        <p role="alert" class={alert}>
          {m.reader_orientation_failed()}
        </p>
      {/if}
    </SettingChoice>
  {:else if orientation.becameUnavailable}
    <p role="status" tabindex="-1" class={note}>
      {m.reader_orientation_unavailable()}
    </p>
  {/if}
</div>
