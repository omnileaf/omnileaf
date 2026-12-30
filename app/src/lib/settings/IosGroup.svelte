<script lang="ts">
  import type { Snippet } from "svelte";

  import {
    IOS_GROUP,
    IOS_GROUP_HEADING,
    IOS_NOTE,
    IOS_PLATE,
  } from "./ios-group-look.ts";

  let {
    heading,
    headingLevel = "h2",
    headingId,
    note,
    noteId,
    children,
  }: {
    heading?: string | undefined;
    headingLevel?: "h2" | "h3";
    headingId?: string | undefined;
    note?: string | undefined;
    noteId?: string | undefined;
    children: Snippet;
  } = $props();

  const ownId = $props.id();
  const titleId = $derived(headingId ?? `${ownId}-title`);
</script>

{#snippet plate()}
  <div data-group-plate class={IOS_PLATE}>{@render children()}</div>
  {#if note !== undefined}
    <p id={noteId} class={IOS_NOTE}>{note}</p>
  {/if}
{/snippet}

{#if heading === undefined}
  <div class={IOS_GROUP}>{@render plate()}</div>
{:else}
  <section aria-labelledby={titleId} class={IOS_GROUP}>
    <svelte:element this={headingLevel} id={titleId} class={IOS_GROUP_HEADING}>
      {heading}
    </svelte:element>
    {@render plate()}
  </section>
{/if}
