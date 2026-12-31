<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import { ITEM_LOOKS, ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { watchLineCount } from "#lib/settings/line-count.ts";
  import { androidRowHeight } from "#lib/settings/setting-row-look.ts";

  import { MAC_INSPECTOR_SMART } from "./filter-sheet-look";

  let {
    label,
    description,
    isOn,
    usesItemRow = false,
    isInspector = false,
    onToggle,
  }: {
    label: string;
    description?: string | undefined;
    isOn: boolean;
    usesItemRow?: boolean;
    isInspector?: boolean;
    onToggle: (isOn: boolean) => void;
  } = $props();

  const id = $props.id();
  const phone = androidListLook();
  let lineCount = $state(0);
  const isMac = currentPlatform() === "macos";
  const isCheckbox = $derived(isMac && !isInspector);
  const titleType = $derived(
    isInspector
      ? MAC_INSPECTOR_SMART.title
      : "text-body font-medium ios:max-large:font-regular large:text-small linux:text-small",
  );
  const rowType = $derived.by(() => {
    if (isInspector) {
      return MAC_INSPECTOR_SMART.row;
    }
    if (usesItemRow) {
      return cn(
        ITEM_LOOKS["row-static"],
        phone.isOn && androidRowHeight({ description, lineCount }),
      );
    }
    return "flex items-center gap-md py-setting-grid-pad text-start inline-full min-block-setting-grid-row";
  });
  const wordsType = $derived(
    isInspector
      ? MAC_INSPECTOR_SMART.words
      : "flex flex-1 flex-col gap-2xs android:max-medium:gap-none",
  );
  const descriptionType = $derived(
    isInspector
      ? MAC_INSPECTOR_SMART.description
      : "text-small text-muted ios:max-large:text-native-row-subtitle large:text-caption linux:text-small",
  );

  function countLines(words: HTMLElement): () => void {
    return watchLineCount(words, (lines) => {
      lineCount = lines;
    });
  }
</script>

{#if isCheckbox}
  <label
    class={[
      "flex items-center gap-md py-setting-grid-pad text-start inline-full min-block-setting-grid-row",
      ROW_FOCUS_RING,
    ]}
  >
    <Checkbox
      bind:checked={() => isOn, onToggle}
      aria-labelledby="{id}-label"
      aria-describedby={description === undefined
        ? undefined
        : `${id}-description`}
    />
    <span class="flex flex-1 flex-col gap-2xs">
      <span
        id="{id}-label"
        data-slot={usesItemRow ? "item-title" : undefined}
        class={usesItemRow ? undefined : titleType}
      >
        {label}
      </span>
      {#if description !== undefined}
        <span
          id="{id}-description"
          data-slot={usesItemRow ? "item-description" : undefined}
          class={usesItemRow
            ? "text-muted"
            : "text-small text-muted large:text-caption ios:max-large:text-native-row-subtitle"}
        >
          {description}
        </span>
      {/if}
    </span>
  </label>
{:else}
  <Switch
    bind:checked={() => isOn, onToggle}
    aria-label={label}
    aria-describedby={description === undefined
      ? undefined
      : `${id}-description`}
    class={[rowType, ROW_FOCUS_RING]}
  >
    <span {@attach phone.isOn ? countLines : undefined} class={wordsType}>
      <span
        data-slot={usesItemRow ? "item-title" : undefined}
        class={usesItemRow ? undefined : titleType}
      >
        {label}
      </span>
      {#if description !== undefined}
        <span
          id="{id}-description"
          data-slot={usesItemRow ? "item-description" : undefined}
          class={usesItemRow ? "text-muted" : descriptionType}
        >
          {description}
        </span>
      {/if}
    </span>
  </Switch>
{/if}
