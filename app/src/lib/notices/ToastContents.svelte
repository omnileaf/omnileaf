<script lang="ts" generics="Props extends Record<string, unknown>">
  import type { Component } from "svelte";

  import type { ToastBatch } from "./toast-batch.svelte";

  let {
    content: Content,
    props,
    batch,
  }: {
    content: Component<Props>;
    props: Props;
    batch: ToastBatch;
  } = $props();
</script>

{#if batch.isVisible}
  <Content {...props} />
{/if}
