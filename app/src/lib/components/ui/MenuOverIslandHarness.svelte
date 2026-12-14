<script lang="ts">
  import { ContextMenu } from "bits-ui";

  import { ContextMenuContent, ContextMenuItem } from "./context-menu/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from "./dropdown-menu/index.ts";
</script>

<div style="pointer-events: auto">
  <button type="button">Behind</button>
</div>
<DropdownMenu>
  <DropdownMenuTrigger>Tag actions</DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuItem>Edit tags</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
<ContextMenu.Root>
  <ContextMenu.Trigger>Cover</ContextMenu.Trigger>
  <ContextMenuContent aria-label="Cover">
    <ContextMenuItem>Open</ContextMenuItem>
  </ContextMenuContent>
</ContextMenu.Root>
