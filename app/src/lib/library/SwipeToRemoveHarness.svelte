<script lang="ts">
  import { RowSwipe } from "#lib/series/row-swipe.svelte.ts";

  import SwipeToRemove from "./SwipeToRemove.svelte";

  let {
    rows,
    onRemove,
    onPress,
    dir,
    widthPx,
  }: {
    rows: readonly string[];
    onRemove: (row: string) => void;
    onPress: (press: string) => void;
    dir: "ltr" | "rtl";
    widthPx: number;
  } = $props();

  const swipe = new RowSwipe((side) => side === "towardStart");
  const listed = $derived(rows.map((name) => ({ name })));
</script>

<ul {dir} style:inline-size="{widthPx}px">
  {#each listed as { name: row } (row)}
    <li>
      <SwipeToRemove
        {swipe}
        key={row}
        label="Remove {row}"
        onRemove={() => {
          onRemove(row);
        }}
      >
        <div class="flex items-center min-block-native-row">
          <span class="flex-1">{row}</span>
          <button
            type="button"
            aria-label="More for {row}"
            class="block-native-row inline-native-row"
            onpointerup={() => {
              onPress(`let go on ${row}`);
            }}
            onclick={() => {
              onPress(`clicked ${row}`);
            }}
          ></button>
        </div>
      </SwipeToRemove>
    </li>
  {/each}
</ul>
