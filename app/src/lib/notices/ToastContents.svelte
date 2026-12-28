<script lang="ts" generics="Props extends Record<string, unknown>">
  import type { Component } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import type { ToastBatch } from "./toast-batch.svelte";

  let {
    id,
    content: Content,
    props,
    batch,
    wasHeard = false,
  }: {
    id: string;
    content: Component<Props>;
    props: Props;
    batch: ToastBatch;
    wasHeard?: boolean;
  } = $props();

  /** The toaster offers no way to bring a toast in without a screen reader reading it out. */
  const comesInUnspoken: Attachment<HTMLElement> = (marker) => {
    marker.closest("[data-sonner-toast]")?.setAttribute("aria-live", "off");
  };
</script>

{#if wasHeard}
  <span hidden {@attach comesInUnspoken}></span>
{/if}
{#if batch.shows(id)}
  <Content {...props} />
{/if}
