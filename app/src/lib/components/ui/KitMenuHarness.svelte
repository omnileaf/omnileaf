<script lang="ts">
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from "./dropdown-menu/index.ts";
  import { Icon } from "./icon/index.ts";
</script>

<DropdownMenu>
  <DropdownMenuTrigger>Tag actions</DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuItem>
      <Icon name="pencil" />
      Edit tags
    </DropdownMenuItem>
    <DropdownMenuItem>Rename tags</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
