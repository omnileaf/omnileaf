<script lang="ts" module>
  import { cn } from "#lib/components/cn.ts";
  import {
    IOS_ROW_SUBTITLE_TYPE,
    IOS_ROW_TITLE_TYPE,
    ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";

  import { LIST_LINE, LIST_TITLE, LIST_WORDS } from "./grouped-rows-look.ts";

  import { IOS_WRAPPING_WORDS } from "./ios-group-look.ts";

  import {
    LINUX_SETTING_LINE,
    LINUX_SETTING_NAME,
  } from "./setting-row-look.ts";

  export type WordsLook = "todays" | "android" | "grouped";

  const WORDS_LOOKS = {
    todays: {
      words: `flex flex-1 flex-col gap-2xs min-inline-none linux:gap-xs ios-grouped:gap-none ${IOS_WRAPPING_WORDS}`,
      label: `font-medium expanded:font-semibold ${LINUX_SETTING_NAME} ${IOS_ROW_TITLE_TYPE}`,
      description: `text-muted text-detail ${LINUX_SETTING_LINE} ${IOS_ROW_SUBTITLE_TYPE}`,
    },
    android: {
      words: "flex flex-1 flex-col max-inline-full",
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

  import { watchLineCount } from "./line-count.ts";

  interface Props {
    readonly id: string;
    readonly label: string;
    readonly description: string | undefined;
    readonly look?: WordsLook;
    readonly class?: ClassValue;
    readonly labelClass?: ClassValue | undefined;
    readonly onLineCount?: ((lines: number) => void) | undefined;
  }

  let {
    id,
    label,
    description,
    look = "todays",
    class: className,
    labelClass,
    onLineCount,
  }: Props = $props();

  const classes = $derived(WORDS_LOOKS[look]);
  let words = $state<HTMLElement | undefined>();

  $effect(() => {
    if (words === undefined || onLineCount === undefined) {
      return;
    }
    return watchLineCount(words, onLineCount);
  });
</script>

<span bind:this={words} class={[classes.words, className]}>
  <span id="{id}-label" class={cn(classes.label, labelClass)}>{label}</span>
  {#if description !== undefined}
    <span id="{id}-description" class={classes.description}>{description}</span>
  {/if}
</span>
