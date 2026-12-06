<script lang="ts">
  import type { LibraryListing } from "#lib/ipc/bindings.ts";
  import type { NameOf } from "#lib/screenshot-mode/stand-ins.ts";

  import { chipsOf } from "./active-filters";
  import FilterChips from "./FilterChips.svelte";
  import { type TagAliases, withoutFilters } from "./library-listing";

  let {
    listing,
    tagName,
    tagAliases,
    onChoose,
    onMore,
  }: {
    listing: LibraryListing;
    tagName: NameOf;
    tagAliases?: TagAliases;
    onChoose: (listing: LibraryListing) => void;
    onMore: () => void;
  } = $props();

  const chips = $derived(chipsOf(listing.filter, tagName, tagAliases));

  function remove(id: string): void {
    const chip = chips.find((candidate) => candidate.id === id);
    if (chip !== undefined) {
      onChoose(chip.remove(listing));
    }
  }
</script>

<FilterChips
  {chips}
  onRemove={remove}
  {onMore}
  onClearAll={() => {
    onChoose(withoutFilters(listing));
  }}
/>
