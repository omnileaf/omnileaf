<script lang="ts">
  import { Tabs as TabsPrimitive } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { tabsLook } from "./looks.ts";

  let {
    ref = $bindable(null),
    class: className,
    onmousedown,
    ...restProps
  }: TabsPrimitive.TriggerProps = $props();

  const platform = currentPlatform();
  const width = lookWidth();
  const look = $derived(tabsLook(platform, width.current));
</script>

<TabsPrimitive.Trigger
  bind:ref
  data-slot="tabs-trigger"
  class={cn(look.trigger, className)}
  onmousedown={(event) => {
    onmousedown?.(event);
    if (event.button === 0) {
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
    }
  }}
  {...restProps}
/>
