<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";

  import { FLUSH_BLEED } from "./android-flush-look.ts";
  import {
    ANDROID_ROW,
    androidRowHeight,
    DISABLED_ROW,
    ROW,
    TINTED,
  } from "./setting-row-look.ts";
  import SettingWords from "./SettingWords.svelte";

  interface Props {
    readonly label: string;
    readonly description?: string | undefined;
    readonly onPress: () => void;
    readonly bleeds?: boolean;
    readonly opensDialog?: boolean;
    /** What the row began is under way. */
    readonly isBusy?: boolean;
    readonly disabled?: boolean;
    readonly class?: ClassValue;
    readonly labelClass?: ClassValue | undefined;
    ref?: HTMLButtonElement | null | undefined;
  }

  let {
    label,
    description,
    onPress,
    class: className,
    labelClass,
    bleeds = false,
    opensDialog = false,
    isBusy = false,
    disabled = false,
    ref = $bindable(),
  }: Props = $props();

  const SPINNER_SIZE = 24;
  const id = $props.id();
  const android = androidListLook();
  const phone = new AndroidPhone();
  let lineCount = $state(0);

  function press(): void {
    if (!isBusy) {
      onPress();
    }
  }

  function countLines(lines: number): void {
    lineCount = lines;
  }
</script>

<button
  bind:this={ref}
  type="button"
  {disabled}
  aria-haspopup={opensDialog ? "dialog" : undefined}
  aria-busy={isBusy || undefined}
  aria-disabled={isBusy || undefined}
  class={[
    android.isOn
      ? [
          ANDROID_ROW,
          androidRowHeight({ description, lineCount }, phone),
          bleeds ? FLUSH_BLEED : "inline-full",
        ]
      : ROW,
    disabled ? DISABLED_ROW : TINTED,
    "transition-control",
    ROW_FOCUS_RING,
    className,
  ]}
  onclick={press}
>
  <SettingWords
    {id}
    {label}
    {description}
    {labelClass}
    look={android.isOn ? "android" : "todays"}
    onLineCount={phone.isOn ? countLines : undefined}
  />
  {#if isBusy}
    <Spinner size={SPINNER_SIZE} class="ms-auto shrink-0" />
  {/if}
</button>
