<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import {
    BALANCING_BUTTON,
    CROWDED_TITLE,
    SHEET_HEAD,
    fitsSheetTitle,
  } from "./crowded-title.ts";

  const CENTRED = {
    row: `${SHEET_HEAD} flex px-sheet-inline pbs-sheet-gap`,
    heading: `flex flex-1 basis-none flex-col items-center text-center min-inline-min ${CROWDED_TITLE}`,
    subtitle:
      "line-clamp-2 text-footnote text-balance inline-none min-inline-full",
    done: "primary",
    isBalanced: true,
  } as const;

  const AT_START = {
    row: "flex items-center gap-md ps-lg pe-md",
    heading: "flex flex-1 flex-col text-start min-inline-none",
    subtitle: "truncate text-small",
    done: "plain",
    isBalanced: false,
  } as const;

  let {
    title,
    subtitle,
    doneLabel,
    onDone,
  }: {
    title: string;
    subtitle?: string;
    doneLabel: string;
    onDone: () => void;
  } = $props();

  const look = currentPlatform() === "android" ? AT_START : CENTRED;
</script>

<div class={look.row} {@attach look.isBalanced && fitsSheetTitle}>
  {#if look.isBalanced}
    <Button
      type="button"
      variant={look.done}
      aria-hidden="true"
      tabindex={-1}
      inert
      class={BALANCING_BUTTON}
    >
      {doneLabel}
    </Button>
  {/if}
  <div class={look.heading}>
    <DialogTitle
      class="text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title text-balance wrap-break-word"
    >
      {title}
    </DialogTitle>
    {#if subtitle !== undefined}
      <p class={["text-muted max-inline-full", look.subtitle]}>
        {subtitle}
      </p>
    {/if}
  </div>
  <Button
    type="button"
    variant={look.done}
    class="ms-auto shrink-0"
    onclick={onDone}
  >
    {doneLabel}
  </Button>
</div>
