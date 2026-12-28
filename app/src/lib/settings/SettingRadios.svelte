<script lang="ts" generics="Option extends string">
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import {
    RadioGroup,
    RadioGroupItem,
  } from "#lib/components/ui/radio-group/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";

  import { currentPlatform } from "#lib/page/platform.ts";

  import { radiosLookFor } from "./radios-look";

  let {
    title,
    options,
    labels,
    hints = {},
    hintsAreShown = true,
    leading,
    startsPage = false,
    chosen,
    onChoose,
  }: {
    title: string;
    options: readonly Option[];
    labels: Record<Option, string>;
    hints?: Partial<Record<Option, string>>;
    hintsAreShown?: boolean;
    leading?: Snippet<[Option]>;
    startsPage?: boolean;
    chosen: Option;
    onChoose: (option: Option) => void;
  } = $props();

  const id = $props.id();
  const android = androidListLook();
  const phone = new AndroidPhone();
  const platform = currentPlatform();
  const look = $derived(radiosLookFor(platform, android.isOn));

  function leadingRowHeight(hint: string | undefined): string | false {
    if (leading === undefined || !phone.isOn) {
      return false;
    }
    return hint === undefined
      ? "min-block-native-row"
      : "min-block-native-row-two";
  }
</script>

<section data-settings-group aria-labelledby="{id}-title" class={look.section}>
  <h2 id="{id}-title" class={[look.heading, startsPage && "android:pbs-none"]}>
    {title}
  </h2>
  <RadioGroup
    {options}
    {chosen}
    {onChoose}
    aria-labelledby="{id}-title"
    class={look.group}
  >
    {#each options as option (option)}
      {const isChosen = $derived(chosen === option)}
      {const hint = $derived(hints[option])}
      <RadioGroupItem
        value={option}
        aria-labelledby="{id}-{option}-label"
        aria-describedby={hint === undefined ? undefined : `${id}-${option}`}
        class={cn(look.row, leadingRowHeight(hint))}
      >
        <span
          aria-hidden="true"
          data-radio-mark
          class={[look.mark, isChosen ? look.markOn : look.markOff]}
        >
          {#if isChosen}
            <span class={look.dot}></span>
          {/if}
        </span>
        {@render leading?.(option)}
        <span class={look.words}>
          <span id="{id}-{option}-label" class={look.label}>
            {labels[option]}
          </span>
          {#if hint !== undefined}
            <span
              id="{id}-{option}"
              class={[look.hint, !hintsAreShown && "sr-only"]}
            >
              {hint}
            </span>
          {/if}
        </span>
      </RadioGroupItem>
    {/each}
  </RadioGroup>
</section>
