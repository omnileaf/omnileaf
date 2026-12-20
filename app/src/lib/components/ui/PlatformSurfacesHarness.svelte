<script lang="ts">
  import { BookCheck, ChevronRight, FolderOpen, Trash } from "@lucide/svelte";
  import { ContextMenu } from "bits-ui";

  import {
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuSeparator,
  } from "./context-menu/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "./dropdown-menu/index.ts";
  import { Icon } from "./icon/index.ts";
  import { Kbd } from "./kbd/index.ts";
  import { Switch } from "./switch/index.ts";
  import { Tooltip } from "./tooltip/index.ts";

  const ICON_SIZE = 16;
</script>

<p class="text-muted">Added Sep 21, 2026</p>
<Switch checked aria-label="Check folders" />
<Tooltip label="Rescan" aria-label="Rescan Sample Comics">R</Tooltip>
<DropdownMenu>
  <DropdownMenuTrigger>More</DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuItem>
      <BookCheck size={ICON_SIZE} aria-hidden="true" />
      Mark read
    </DropdownMenuItem>
    <DropdownMenuItem>
      <span class="flex-1">Move to</span>
      <ChevronRight size={ICON_SIZE} aria-hidden="true" />
    </DropdownMenuItem>
    <DropdownMenuItem>
      <Icon name="pencil" size={20} />
      Edit details
    </DropdownMenuItem>
    <DropdownMenuItem>Rename</DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuItem tone="danger">
      <Trash size={ICON_SIZE} aria-hidden="true" />
      Delete
      <Kbd aria-hidden="true">Del</Kbd>
    </DropdownMenuItem>
    <DropdownMenuItem disabled>
      Share
      <Kbd aria-hidden="true">Ctrl+S</Kbd>
    </DropdownMenuItem>
    <DropdownMenuSeparator />
    <DropdownMenuRadioGroup value="grid">
      <DropdownMenuRadioItem value="grid">Grid</DropdownMenuRadioItem>
      <DropdownMenuRadioItem value="list">List</DropdownMenuRadioItem>
    </DropdownMenuRadioGroup>
  </DropdownMenuContent>
</DropdownMenu>
<ContextMenu.Root>
  <ContextMenu.Trigger>Cover</ContextMenu.Trigger>
  <ContextMenuContent>
    <ContextMenuItem>
      <FolderOpen size={ICON_SIZE} aria-hidden="true" />
      Open
    </ContextMenuItem>
    <ContextMenuSeparator />
    <ContextMenuItem>Remove</ContextMenuItem>
  </ContextMenuContent>
</ContextMenu.Root>
