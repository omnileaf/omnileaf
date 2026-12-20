<script lang="ts">
  import { ContextMenu as ContextMenuPrimitive } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { menuLook } from "../menu-look.ts";

  let {
    ref = $bindable(null),
    tone = "plain",
    class: className,
    ...restProps
  }: ContextMenuPrimitive.ItemProps & { tone?: "plain" | "danger" } = $props();
  const look = menuLook(currentPlatform());
</script>

<ContextMenuPrimitive.Item
  bind:ref
  data-slot="context-menu-item"
  class={cn(
    "flex cursor-default items-center gap-sm rounded-menu-item px-menu-item-inline text-label outline-none select-none min-block-menu-item data-highlighted:bg-menu-highlight data-highlighted:text-on-menu-highlight",
    look.item,
    look.leadingIcon,
    tone === "danger" ? ["text-danger", look.dangerItem] : look.leadingIconInk,
    className,
  )}
  {...restProps}
/>
