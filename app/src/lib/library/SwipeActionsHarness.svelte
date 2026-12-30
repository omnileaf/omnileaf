<script lang="ts">
  import { RowSwipe } from "#lib/series/row-swipe.svelte.ts";
  import type { SwipeSide } from "#lib/series/swipe.ts";

  import SwipeActions, { type SwipeAction } from "./SwipeActions.svelte";

  let {
    rows,
    actions,
    onFullSwipe,
    canSwipe,
    dir,
  }: {
    rows: readonly string[];
    actions: readonly SwipeAction[];
    onFullSwipe: (row: string) => void;
    canSwipe: (side: SwipeSide) => boolean;
    dir: "ltr" | "rtl";
  } = $props();

  const swipe = new RowSwipe((side) => canSwipe(side));
  const listed = $derived(rows.map((name) => ({ name })));
</script>

<ul {dir} style:inline-size="358px">
  {#each listed as { name: row } (row)}
    <li>
      <SwipeActions
        {swipe}
        key={row}
        {actions}
        onFullSwipe={() => {
          onFullSwipe(row);
        }}
      >
        <span class="flex items-center min-block-native-row">{row}</span>
      </SwipeActions>
    </li>
  {/each}
</ul>
