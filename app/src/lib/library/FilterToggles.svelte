<script lang="ts" generics="Value extends string">
  import { SETTING_LABEL } from "#lib/reader/sheet-row-look.ts";
  import { Check } from "@lucide/svelte";
  import { Toggle } from "bits-ui";
  import type { Snippet } from "svelte";

  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import {
    ANDROID_FILTER_CHIP,
    FILTER_SETTING_LABEL_TYPE,
    LINUX_FILTER,
    MAC_INSPECTOR,
    MAC_INSPECTOR_CHIP,
  } from "./filter-sheet-look";

  interface ToggleOption {
    readonly value: Value;
    readonly label: string;
  }

  const CHECK_SIZE = 14;
  const ANDROID_CHECK_SIZE = 18;

  let {
    label,
    options,
    chosen,
    isInspector = false,
    onToggle,
    children,
  }: {
    label: string;
    options: readonly ToggleOption[];
    chosen: readonly Value[];
    isInspector?: boolean;
    onToggle: (value: Value) => void;
    children?: Snippet;
  } = $props();

  const id = $props.id();
  const platform = currentPlatform();
  const isAndroid = platform === "android";

  const DEFAULT_CHIP =
    "flex shrink-0 items-center gap-xs rounded-control border px-md text-small font-medium whitespace-nowrap block-search-chip ios:rounded-full ios:border-0 ios:block-native-segment linux:rounded-full touch:touch-target-around";
  const DEFAULT_CHIP_CHOSEN =
    "border-transparent bg-chip ios:bg-native-accent-soft ios:font-semibold ios:text-foreground";
  const DEFAULT_CHIP_OTHER =
    "border-border bg-card hover:bg-hover ios:bg-native-button-outline ios:hover:bg-native-button-outline linux:border-field linux:bg-input-fill linux:hover:bg-hover";

  function labelClassOf(): string {
    if (isInspector) {
      return MAC_INSPECTOR.label;
    }
    return isAndroid ? FILTER_SETTING_LABEL_TYPE : SETTING_LABEL;
  }

  function groupClassOf(): string {
    if (isInspector) {
      return MAC_INSPECTOR_CHIP.group;
    }
    return platform === "linux"
      ? LINUX_FILTER.chipGroup
      : "flex flex-wrap gap-sm";
  }

  function chipClassOf(isChosen: boolean): string[] {
    if (isInspector) {
      return [
        MAC_INSPECTOR_CHIP.chip,
        isChosen ? MAC_INSPECTOR_CHIP.chosen : MAC_INSPECTOR_CHIP.other,
      ];
    }
    if (isAndroid) {
      return [
        ANDROID_FILTER_CHIP.chip,
        isChosen ? ANDROID_FILTER_CHIP.chosen : ANDROID_FILTER_CHIP.other,
      ];
    }
    return [DEFAULT_CHIP, isChosen ? DEFAULT_CHIP_CHOSEN : DEFAULT_CHIP_OTHER];
  }
</script>

<div
  class={[
    "flex flex-col gap-sm",
    !isInspector && (isAndroid ? "py-sm" : "py-setting-grid-pad"),
    isAndroid && "ps-lg pe-xl",
  ]}
>
  <p {id} class={labelClassOf()}>
    {label}
  </p>
  <div role="group" aria-labelledby={id} class={groupClassOf()}>
    {#each options as option (option.value)}
      {const isChosen = $derived(chosen.includes(option.value))}
      <Toggle.Root
        bind:pressed={
          () => isChosen,
          () => {
            onToggle(option.value);
          }
        }
        class={chipClassOf(isChosen)}
      >
        {#if isChosen && isAndroid}
          <Icon name="check" size={ANDROID_CHECK_SIZE} />
        {:else if isChosen}
          <Check
            size={isInspector ? MAC_INSPECTOR_CHIP.iconSize : CHECK_SIZE}
            aria-hidden="true"
          />
        {/if}
        {option.label}
      </Toggle.Root>
    {/each}
    {@render children?.()}
  </div>
</div>
