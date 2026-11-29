<script lang="ts" module>
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";

  import { LIST_LINE, LIST_TITLE, LIST_WORDS } from "./grouped-rows-look.ts";

  export type WordsLook = "todays" | "android" | "grouped";

  const WORDS_LOOKS = {
    todays: {
      words: "flex flex-1 flex-col gap-2xs min-inline-none",
      label: "font-medium expanded:font-semibold",
      description: "text-muted text-detail",
    },
    android: {
      words: "flex flex-1 flex-col min-inline-none",
      label: "tracking-native-row-title",
      description: `text-muted ${ROW_SUBTITLE_TYPE}`,
    },
    grouped: {
      words: `flex flex-1 flex-col min-inline-none ${LIST_WORDS}`,
      label: LIST_TITLE,
      description: LIST_LINE,
    },
  } as const satisfies Record<WordsLook, object>;
</script>

<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  interface Props {
    readonly id: string;
    readonly label: string;
    readonly description: string | undefined;
    readonly look?: WordsLook;
    readonly class?: ClassValue;
    readonly labelClass?: ClassValue | undefined;
    isWrapped?: boolean;
  }

  let {
    id,
    label,
    description,
    look = "todays",
    class: className,
    labelClass,
    isWrapped = $bindable(false),
  }: Props = $props();

  const LINE_SLACK = 1.5;

  const classes = $derived(WORDS_LOOKS[look]);
  let descriptionElement = $state<HTMLElement | undefined>();
  let descriptionHeight = $state(0);

  $effect(() => {
    isWrapped =
      descriptionElement !== undefined &&
      descriptionHeight >
        Number.parseFloat(getComputedStyle(descriptionElement).lineHeight) *
          LINE_SLACK;
  });
</script>

<span class={[classes.words, className]}>
  <span id="{id}-label" class={[classes.label, labelClass]}>{label}</span>
  {#if description !== undefined}
    <span
      bind:this={descriptionElement}
      bind:clientHeight={descriptionHeight}
      id="{id}-description"
      class={classes.description}
    >
      {description}
    </span>
  {/if}
</span>
