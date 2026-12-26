<script lang="ts">
  import {
    Checkbox as CheckboxPrimitive,
    type WithoutChildrenOrChild,
  } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { DashMark } from "#lib/icons/control-marks.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import CheckMark from "./check-mark.svelte";
  import { CHECKBOX_GLYPH } from "./checkbox-glyph.ts";
  import MaterialMark from "./material-mark.svelte";

  const isMaterial = currentPlatform() === "android";
  const DASH_SIZE = 14;
  const DASH_STROKE = 3;
  const MACOS_CHECKBOX =
    "macos:rounded-native-checkbox macos:border-0 macos:bg-native-radio-field macos:shadow-native-radio-rim macos:active:bg-native-control-fill-pressed macos:disabled:opacity-50 macos:aria-checked:bg-accent macos:aria-checked:shadow-none macos:aria-checked:active:bg-accent macos:aria-checked:active:shadow-native-radio-pressed-on macos:inactive:aria-checked:bg-native-check-inactive-fill macos:inactive:aria-checked:text-native-on-check-inactive macos:inactive:aria-[checked=mixed]:bg-native-check-inactive-fill macos:inactive:aria-[checked=mixed]:text-native-on-check-inactive";

  let {
    ref = $bindable(null),
    checked = $bindable(false),
    indeterminate = $bindable(false),
    class: className,
    ...restProps
  }: WithoutChildrenOrChild<CheckboxPrimitive.RootProps> = $props();
</script>

<CheckboxPrimitive.Root
  bind:ref
  bind:checked
  bind:indeterminate
  class={cn(
    "flex shrink-0 items-center justify-center rounded-checkbox border border-control-edge bg-checkbox-off text-on-accent block-checkbox inline-checkbox focus-visible:focus-ring aria-checked:border-accent aria-checked:bg-accent android:border-2 windows:shadow-raised linux:shadow-raised",
    MACOS_CHECKBOX,
    !checked && !indeterminate && "android:border-muted",
    indeterminate &&
      "border-accent bg-accent macos:bg-accent macos:shadow-none macos:active:bg-accent macos:active:shadow-native-radio-pressed-on",
    className,
  )}
  {...restProps}
>
  {#snippet children({ checked: isChecked, indeterminate: isSome })}
    {#if isSome && isMaterial}
      <MaterialMark shape="dash" />
    {:else if isSome}
      <DashMark
        size={DASH_SIZE}
        strokeWidth={DASH_STROKE}
        aria-hidden="true"
        class={CHECKBOX_GLYPH}
      />
    {:else if isChecked}
      <CheckMark />
    {/if}
  {/snippet}
</CheckboxPrimitive.Root>
