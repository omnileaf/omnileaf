<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { ClassValue } from "svelte/elements";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { ANDROID_FILTER_CHIP_LOOK } from "#lib/library/filter-chip-look.ts";
  import type { FilterCondition } from "#lib/library/library-listing.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    keepSearchInputFocus,
    returnSearchInputFocus,
  } from "./condition-focus";
  import { followConditionReflow } from "./condition-reflow.svelte";
  import { CONDITION_LABELS } from "./condition-labels";

  type Look = "row" | "field" | "material";

  const REMOVE_ICON_SIZE = 12;

  const LOOKS = {
    row: {
      list: "flex-wrap",
      chip: "block-search-chip ps-search-chip-start pe-xs",
      remove: "block-chip-remove inline-chip-remove",
    },
    field: {
      list: "flex-wrap",
      chip: "block-search-chip-wide ps-label pe-xs",
      remove: "block-chip-remove-wide inline-chip-remove-wide",
    },
    material: {
      list: "flex-wrap items-center gap-y-lg py-sm",
      chip: [ANDROID_FILTER_CHIP_LOOK.chip, "gap-none bg-transparent pe-xs"],
      remove:
        "relative -ms-2xs block-native-icon inline-native-icon before:absolute before:inset-e-none before:block-touch-target before:inline-touch-target",
    },
  } satisfies Record<
    Look,
    { list: ClassValue; chip: ClassValue; remove: ClassValue }
  >;

  let {
    conditions,
    onRemove,
    input = null,
    look,
    class: className,
  }: {
    conditions: readonly FilterCondition[];
    onRemove: (condition: FilterCondition) => void;
    input?: HTMLInputElement | null;
    look: Look;
    class?: ClassValue;
  } = $props();
  let row = $state<HTMLUListElement | null>(null);

  followConditionReflow(() => ({
    root: look === "row" ? row : null,
    conditions,
    isComposing: false,
  }));
</script>

<ul
  bind:this={row}
  aria-label={m.search_conditions()}
  class={["flex gap-xs", LOOKS[look].list, className]}
>
  {#each conditions as condition (condition)}
    {const removeLabel = $derived(
      m.search_remove_condition({
        condition: CONDITION_LABELS[condition](),
      }),
    )}
    <Badge look="condition" class={LOOKS[look].chip}>
      {#snippet child({ props })}
        <li {...props} data-condition-reflow="condition">
          {CONDITION_LABELS[condition]()}
          <Tooltip
            label={removeLabel}
            type="button"
            aria-label={removeLabel}
            onpointerdown={(event: PointerEvent) => {
              keepSearchInputFocus(event, input);
            }}
            onclick={(event: MouseEvent) => {
              returnSearchInputFocus(event, input);
              onRemove(condition);
            }}
          >
            {#snippet child({ props: removeProps })}
              <Button {...removeProps} look="icon" class={LOOKS[look].remove}>
                <X
                  size={look === "material"
                    ? ANDROID_FILTER_CHIP_LOOK.removeSize
                    : REMOVE_ICON_SIZE}
                  strokeWidth={2.5}
                  aria-hidden="true"
                />
              </Button>
            {/snippet}
          </Tooltip>
        </li>
      {/snippet}
    </Badge>
  {/each}
</ul>
