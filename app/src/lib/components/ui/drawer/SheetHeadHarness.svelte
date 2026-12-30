<script lang="ts">
  import { Dialog } from "bits-ui";
  import type { ComponentProps } from "svelte";

  import { SheetBar, SheetHeader } from "./index.ts";

  let {
    header,
    bar,
  }: {
    header?: ComponentProps<typeof SheetHeader>;
    bar?: ComponentProps<typeof SheetBar>;
  } = $props();
</script>

<Dialog.Root open>
  {#if header !== undefined}
    <SheetHeader {...header} />
  {/if}
  {#if bar !== undefined}
    <SheetBar {...bar} />
  {/if}
</Dialog.Root>
