<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPhone } from "#lib/page/platform.ts";

  import { FLUSH_BLEED } from "./android-flush-look.ts";
  import { LIST_ROW } from "./grouped-rows-look.ts";
  import { IOS_TWO_LINE_ROW } from "./ios-group-look.ts";
  import {
    ANDROID_ROW,
    androidRowHeight,
    DISABLED_ROW,
    ROW,
    TINTED,
  } from "./setting-row-look.ts";
  import SettingWords, { type WordsLook } from "./SettingWords.svelte";

  interface Props {
    readonly label: string;
    readonly description?: string | undefined;
    readonly isOn: boolean;
    readonly onToggle: () => void;
    readonly class?: ClassValue;
    readonly labelClass?: ClassValue | undefined;
    readonly bleeds?: boolean;
    readonly grouped?: boolean;
    readonly disabled?: boolean;
  }

  let {
    label,
    description,
    isOn,
    onToggle,
    class: className,
    labelClass,
    bleeds = false,
    grouped = false,
    disabled = false,
  }: Props = $props();

  const GROUPED_ROW = `${LIST_ROW} text-start inline-full`;

  const GROUPED_PRESSED = "active:bg-native-group-row-pressed";

  const id = $props.id();
  const platform = currentPlatform();
  const width = new WindowWidth();
  const android = androidListLook();
  const phone = new AndroidPhone();
  let lineCount = $state(0);

  function countLines(lines: number): void {
    lineCount = lines;
  }
  const look: WordsLook = $derived(
    android.isOn ? "android" : grouped ? "grouped" : "todays",
  );
  const rowLook = $derived(
    look === "android"
      ? [
          ANDROID_ROW,
          androidRowHeight({ description, lineCount }, phone),
          bleeds ? FLUSH_BLEED : "inline-full",
          !disabled && TINTED,
        ]
      : look === "grouped"
        ? [GROUPED_ROW, GROUPED_PRESSED]
        : [
            ROW,
            description !== undefined && IOS_TWO_LINE_ROW,
            !disabled && TINTED,
          ],
  );
  const togglesFromSwitchAlone = $derived(
    platform === "ios" && isPhone(platform, width.current),
  );
</script>

{#if togglesFromSwitchAlone}
  <div
    data-setting-row
    class={[ROW, description !== undefined && IOS_TWO_LINE_ROW, className]}
  >
    <SettingWords {id} {label} {description} />
    <Switch
      bind:checked={() => isOn, onToggle}
      {disabled}
      aria-label={label}
      aria-describedby={description === undefined
        ? undefined
        : `${id}-description`}
      class={["native-target ms-auto shrink-0 rounded-full", ROW_FOCUS_RING]}
    />
  </div>
{:else}
  <Switch
    data-setting-row
    bind:checked={() => isOn, onToggle}
    {disabled}
    aria-label={label}
    aria-describedby={description === undefined
      ? undefined
      : `${id}-description`}
    class={[
      rowLook,
      ROW_FOCUS_RING,
      disabled && look !== "android" && "text-muted",
      className,
    ]}
  >
    <SettingWords
      {id}
      {label}
      {description}
      {look}
      {labelClass}
      onLineCount={phone.isOn ? countLines : undefined}
      class={[disabled && look === "android" && DISABLED_ROW]}
    />
  </Switch>
{/if}
