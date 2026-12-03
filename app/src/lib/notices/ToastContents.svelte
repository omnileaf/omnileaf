<script lang="ts" generics="Props extends Record<string, unknown>">
  import type { Component } from "svelte";

  import type { ToastBatch } from "./toast-batch.svelte";

  let {
    id,
    content: Content,
    props,
    batch,
  }: {
    id: string;
    content: Component<Props>;
    props: Props;
    batch: ToastBatch;
  } = $props();
</script>

{#if batch.shows(id)}
  <Content {...props} />
{/if}
