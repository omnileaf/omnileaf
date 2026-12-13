<script lang="ts">
  import { Button } from "../button/index.ts";
  import { Icon } from "../icon/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
  } from "./index.ts";

  let {
    opener,
    menuLabel,
  }: { opener: string; menuLabel?: string | undefined } = $props();
</script>

<DropdownMenu>
  <DropdownMenuTrigger>
    {#snippet child({ props })}
      <Button {...props} variant="plain" iconOnly label={opener}>
        <Icon name="ellipsis" />
      </Button>
    {/snippet}
  </DropdownMenuTrigger>
  <DropdownMenuContent aria-label={menuLabel}>
    <DropdownMenuItem>Mark read</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
