<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { BarsReader } from "./bars-reader.svelte.ts";

  const {
    pages,
    look,
  }: {
    pages: BarsReader["pages"];
    look?: string | undefined;
  } = $props();
</script>

{#if pages.returnPage !== undefined}
  <Button
    type="button"
    class={[
      "self-center text-center wrap-anywhere whitespace-normal block-auto min-block-touch-target",
      look,
    ]}
    {@attach pages.keepsFocusInBook}
    onclick={pages.goBack}
  >
    {m.reader_return_to_page({ page: pages.returnPage + 1 })}
  </Button>
{/if}
