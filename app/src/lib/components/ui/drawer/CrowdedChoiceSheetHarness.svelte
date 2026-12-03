<script lang="ts">
  import { Dialog } from "bits-ui";

  import SegmentedControl from "#lib/page/SegmentedControl.svelte";

  import { DrawerContent } from "./index.ts";

  const OPTIONS = ["first", "last"] as const;
  const LABELS = {
    first: () => "The first book in the folder",
    last: () => "The last book in the folder",
  };
</script>

<Dialog.Root open>
  <DrawerContent onDismiss={() => undefined} aria-label="Volume 3">
    <p id="order">Order</p>
    <div style="inline-size: 6rem">
      <SegmentedControl
        options={OPTIONS}
        labels={LABELS}
        chosen="first"
        labelledBy="order"
        onChoose={() => undefined}
      >
        {#snippet crowded()}
          <button type="button">Choose the order</button>
        {/snippet}
      </SegmentedControl>
    </div>
  </DrawerContent>
</Dialog.Root>
