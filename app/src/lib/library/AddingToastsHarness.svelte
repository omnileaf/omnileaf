<script lang="ts">
  import { type ComponentProps, untrack } from "svelte";

  import AddingToasts from "./AddingToasts.svelte";
  import {
    type FolderOrderOffers,
    shareFolderOrderOffers,
  } from "./folder-order-offers.ts";
  import {
    type FolderRemovals,
    shareFolderRemovals,
  } from "./folder-removals.ts";

  let {
    orders,
    removals,
    ...props
  }: ComponentProps<typeof AddingToasts> & {
    orders: FolderOrderOffers;
    removals: FolderRemovals;
  } = $props();

  shareFolderOrderOffers(untrack(() => orders));
  shareFolderRemovals(untrack(() => removals));
</script>

<AddingToasts {...props} />
