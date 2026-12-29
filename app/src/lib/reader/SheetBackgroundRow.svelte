<script lang="ts">
  import {
    RadioGroup,
    RadioGroupItem,
  } from "#lib/components/ui/radio-group/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { ReaderBackground } from "./reader-settings.svelte.ts";
  import { SHEET_ROW, SHEET_ROW_LABEL } from "./sheet-row-look.ts";

  const COLOURS = {
    black: { name: m.reader_background_black, ground: "bg-reader-black" },
    grey: { name: m.reader_background_grey, ground: "bg-reader-grey" },
    white: { name: m.reader_background_white, ground: "bg-reader-white" },
  } satisfies Record<ReaderBackground, { name: () => string; ground: string }>;
  const BACKGROUNDS = ["black", "grey", "white"] as const;

  let {
    background,
    onChoose,
  }: {
    background: ReaderBackground;
    onChoose: (background: ReaderBackground) => void;
  } = $props();

  const id = $props.id();
</script>

<div data-slot="setting-row" class={SHEET_ROW}>
  <span {id} class={SHEET_ROW_LABEL}>{m.reader_background()}</span>
  <RadioGroup
    aria-labelledby={id}
    options={BACKGROUNDS}
    chosen={background}
    orientation="horizontal"
    {onChoose}
    class="flex ios:ms-auto"
  >
    {#each BACKGROUNDS as colour (colour)}
      <RadioGroupItem
        value={colour}
        aria-label={COLOURS[colour].name()}
        class="group/swatch grid place-items-center rounded-full block-native-target inline-native-target"
      >
        <span
          class={[
            "rounded-full border border-native-button-outline-edge outline-offset-3 outline-accent block-sheet-swatch inline-sheet-swatch group-aria-checked/swatch:outline-2 ios:border-field",
            COLOURS[colour].ground,
          ]}
        ></span>
      </RadioGroupItem>
    {/each}
  </RadioGroup>
</div>
