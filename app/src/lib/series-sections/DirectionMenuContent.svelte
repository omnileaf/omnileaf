<script lang="ts">
  import {
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import type { SortDirection } from "#lib/ipc/bindings.ts";
  import { isSortDirection, ORDERS } from "#lib/series/book-listing.ts";

  let {
    direction,
    onDirection,
  }: {
    direction: SortDirection;
    onDirection: (direction: SortDirection) => void;
  } = $props();
</script>

<DropdownMenuContent to="main" align="end" class="min-inline-book-menu">
  <DropdownMenuRadioGroup
    value={direction}
    onValueChange={(chosen: string) => {
      if (isSortDirection(chosen)) {
        onDirection(chosen);
      }
    }}
  >
    {#each ORDERS as one (one.direction)}
      <DropdownMenuRadioItem value={one.direction}>
        {one.label()}
      </DropdownMenuRadioItem>
    {/each}
  </DropdownMenuRadioGroup>
</DropdownMenuContent>
