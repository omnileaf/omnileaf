<script lang="ts">
  import { type ComponentProps, untrack } from "svelte";

  import { type LibraryPlace, setLibraryPlace } from "./library-place";
  import SeriesCovers from "./SeriesCovers.svelte";

  let {
    place,
    ...covers
  }: { place: LibraryPlace } & ComponentProps<typeof SeriesCovers> = $props();

  setLibraryPlace(untrack(() => place));
</script>

<main class="overflow-y-auto block-dvh">
  <div {@attach place.follow}>
    <SeriesCovers {...covers} />
  </div>
</main>
