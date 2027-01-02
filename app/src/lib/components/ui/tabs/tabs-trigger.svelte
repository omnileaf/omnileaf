<script lang="ts">
  import { Tabs as TabsPrimitive } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { TABS_LOOKS } from "./looks.ts";

  let {
    ref = $bindable(null),
    class: className,
    onmousedown,
    ...restProps
  }: TabsPrimitive.TriggerProps = $props();

  const look = TABS_LOOKS[currentPlatform()];
</script>

<TabsPrimitive.Trigger
  bind:ref
  data-slot="tabs-trigger"
  class={cn(look.trigger, className)}
  onmousedown={(event) => {
    onmousedown?.(event);
    if (event.button === 0) {
      event.preventDefault();
      event.currentTarget.focus({
        preventScroll: true,
        focusVisible: false,
      });
    }
  }}
  {...restProps}
/>
