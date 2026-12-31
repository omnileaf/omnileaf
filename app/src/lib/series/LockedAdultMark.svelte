<script lang="ts">
  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
    ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import RatedAdultNote from "./RatedAdultNote.svelte";
  import {
    SHEET_ROW_TITLE,
    SHEET_SWITCH_ROW,
    SHEET_SWITCH_WORDS,
  } from "./sheet-field-look.ts";

  const LINK =
    "rounded-link text-foreground underline decoration-foreground/40 underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

  let { isSheet = false }: { isSheet?: boolean } = $props();

  const id = $props.id();
  const isAndroid = currentPlatform() === "android";
</script>

<div
  class={isSheet
    ? SHEET_SWITCH_ROW
    : "flex items-center gap-md py-md min-block-touch-target"}
>
  <span class={isSheet ? SHEET_SWITCH_WORDS : "flex flex-1 flex-col gap-2xs"}>
    <span
      class={isSheet
        ? SHEET_ROW_TITLE
        : [
            "font-medium",
            !isAndroid && "expanded:font-semibold",
            IOS_ROW_TITLE_TYPE,
          ]}
    >
      {m.edit_details_mark_adult()}
    </span>
    <span
      id="{id}-description"
      class={[
        isSheet ? ROW_SUBTITLE_TYPE : ["text-detail", IOS_ROW_SUBTITLE_TYPE],
        "text-muted",
      ]}
    >
      <RatedAdultNote linkClass={LINK} />
    </span>
  </span>
  <Switch
    checked
    disabled
    aria-label={m.edit_details_mark_adult()}
    aria-describedby="{id}-description"
    class="disabled:cursor-not-allowed disabled:opacity-50"
  />
</div>
