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
    wiresOpenerLate = false,
    isOpen = $bindable(false),
  }: {
    opener: string;
    menuLabel?: string | undefined;
    wiresOpenerLate?: boolean;
    isOpen?: boolean;
  } = $props();
  let isOpenerWired = $state(false);

  $effect(() => {
    if (!isOpen || !wiresOpenerLate) {
      return undefined;
    }
    const wiring = setTimeout(() => {
      isOpenerWired = true;
    });
    return () => {
      clearTimeout(wiring);
    };
  });
</script>

<DropdownMenu bind:open={isOpen}>
  <DropdownMenuTrigger>
    {#snippet child({ props })}
      <Button
        {...props}
        aria-controls={wiresOpenerLate && !isOpenerWired
          ? undefined
          : (props["aria-controls"] as string | undefined)}
        variant="plain"
        iconOnly
        label={opener}
      >
        <Icon name="ellipsis" />
      </Button>
    {/snippet}
  </DropdownMenuTrigger>
  <DropdownMenuContent aria-label={menuLabel}>
    <DropdownMenuItem>Mark read</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
