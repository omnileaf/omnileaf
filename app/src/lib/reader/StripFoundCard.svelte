<script lang="ts">
  import { ArrowDownUp } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    Card,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
  } from "#lib/components/ui/card/index.ts";
  import { keepsToastsAbovePageCard } from "#lib/notices/toast-room.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { stripFoundLook } from "./strip-found-look.ts";

  const ICON_SIZE = 20;

  let { onChange, onDone }: { onChange: () => void; onDone: () => void } =
    $props();

  const titleId = $props.id();
  const chrome = getReaderChrome();
  const look = $derived(
    stripFoundLook(chrome.platform, chrome.width, chrome.isOnPhoneOnItsSide),
  );
</script>

<Card
  role="note"
  aria-labelledby={titleId}
  class={[
    "absolute inset-s-reader-side-start inset-e-reader-side-end flex flex-col py-lg shadow-reader-glass expanded:inset-x-none expanded:mx-auto expanded:inline-reader-guide-wide",
    look.card,
  ]}
  {@attach keepsToastsAbovePageCard}
>
  <CardHeader class={look.header}>
    <div class="flex items-center gap-sm">
      {#if look.hasBadge}
        <span
          class="flex items-center justify-center rounded-shadcn-control bg-chip block-reader-dense inline-reader-dense"
        >
          <ArrowDownUp size={ICON_SIZE} aria-hidden="true" />
        </span>
      {/if}
      <CardTitle id={titleId} class={look.title}>
        {m.reader_strip_found_title()}
      </CardTitle>
    </div>
    <CardDescription class={look.body}>
      {m.reader_strip_found_body()}
    </CardDescription>
  </CardHeader>
  <CardFooter class="px-lg {look.footer}">
    <Button
      type="button"
      {...look.change}
      class={look.button}
      onclick={onChange}
    >
      {m.reader_change()}
    </Button>
    <Button type="button" {...look.done} class={look.button} onclick={onDone}>
      {m.reader_guide_done()}
    </Button>
  </CardFooter>
</Card>
