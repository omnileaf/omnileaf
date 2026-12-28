<script lang="ts">
  import { type Snippet, untrack } from "svelte";

  import VirtualGrid from "./VirtualGrid.svelte";

  interface Item {
    readonly id: string;
    readonly name: string;
  }

  interface Owner {
    readonly items: readonly Item[];
  }

  let {
    owner,
    hides,
    cell,
  }: {
    owner: Owner | undefined;
    hides: number;
    cell: Snippet<[Item]>;
  } = $props();

  /** Follows the owner from an effect, as a page does that keeps what it shows until its next data has come. */
  let shown = $state.raw(untrack(() => owner));

  $effect(() => {
    shown = owner;
  });
</script>

{#if shown === undefined}
  <p>Gone</p>
{:else}
  <VirtualGrid
    items={shown.items.slice(hides)}
    key={(item: Item) => item.id}
    label="Samples"
    isComplete
    {cell}
    class="grid-cols-4 gap-lg"
  />
{/if}
