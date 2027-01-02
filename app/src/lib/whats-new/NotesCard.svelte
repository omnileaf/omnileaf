<script lang="ts">
  import { NOTES_CARD_LOOKS, type NotesCardPlace } from "./notes-card-look.ts";

  let {
    heading,
    place,
    summaries,
  }: {
    heading: string;
    place: NotesCardPlace;
    summaries: readonly string[];
  } = $props();

  const headingId = $props.id();
  const look = $derived(NOTES_CARD_LOOKS[place]);
</script>

<section aria-labelledby={headingId} class={look.card}>
  <svelte:element this={look.headingTag} id={headingId} class={look.heading}>
    {heading}
  </svelte:element>
  <ul dir="ltr" class="divide-y divide-border">
    {#each summaries as summary, index (index)}
      <li
        lang="en"
        dir="ltr"
        class="py-md text-small font-medium wrap-anywhere {look.note}"
      >
        {summary}
      </li>
    {/each}
  </ul>
</section>
