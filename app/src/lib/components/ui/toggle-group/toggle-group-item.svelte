<script lang="ts">
  import { ToggleGroup as ToggleGroupPrimitive } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: ToggleGroupPrimitive.ItemProps = $props();
</script>

<ToggleGroupPrimitive.Item
  bind:ref
  data-slot="toggle-group-item"
  class={cn(
    "room-for-semibold-label -ms-px flex items-center justify-center border border-border bg-background px-md text-small font-medium whitespace-nowrap text-foreground transition-control min-block-segment-item first:ms-none first:rounded-s-segment-outer last:rounded-e-segment-outer hover:bg-hover aria-checked:bg-hover aria-checked:font-semibold aria-checked:text-on-accent-soft data-disabled:opacity-50 data-disabled:hover:bg-background max-expanded:touch-target-across max-expanded:px-toggle-touch max-expanded:text-body max-expanded:min-block-touch-target ios:ms-none ios:rounded-ios-segment-item ios:border-transparent ios:bg-transparent ios:hover:bg-transparent ios:aria-checked:bg-ios-cell ios:aria-checked:text-foreground ios:aria-checked:shadow-ios-segment ios:max-expanded:text-native-segment/native-segment ios:max-expanded:tracking-native-segment android:aria-checked:text-foreground macos:rounded-macos-control windows:rounded-windows-control windows:border-windows-stroke windows:bg-windows-control windows:aria-checked:border-accent windows:aria-checked:bg-accent windows:aria-checked:text-on-accent linux:relative linux:ms-none linux:rounded-segment-outer linux:border-transparent linux:bg-transparent linux:px-segment-inline linux:text-tab-idle linux:min-block-segment-pill linux:before:absolute linux:before:inset-x-none linux:before:-inset-y-xs linux:before:content-[''] linux:hover:bg-transparent linux:hover:text-foreground linux:aria-checked:bg-raised linux:aria-checked:text-foreground linux:aria-checked:shadow-segment",
    className,
  )}
  {...restProps}
/>
