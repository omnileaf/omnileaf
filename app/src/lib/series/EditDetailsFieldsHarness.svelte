<script lang="ts">
  import type { SeriesDetails, SeriesPerson } from "#lib/ipc/bindings.ts";

  import { AddingPerson } from "./adding-person.svelte.ts";
  import AddPersonDialog from "./AddPersonDialog.svelte";
  import type { DetailDraft } from "./detail-edits.ts";
  import EditDetailsFields from "./EditDetailsFields.svelte";

  let {
    details,
    draft,
    isAndroid,
    onDraft,
  }: {
    details: SeriesDetails;
    draft: DetailDraft;
    isAndroid: boolean;
    onDraft: (draft: DetailDraft) => void;
  } = $props();

  const id = $props.id();
  const adding = new AddingPerson();
</script>

<EditDetailsFields
  {id}
  {details}
  countsAgeRatings
  {draft}
  {adding}
  {isAndroid}
  {onDraft}
  offerUndo={() => undefined}
  onRemoved={() => undefined}
/>
<AddPersonDialog
  {adding}
  people={draft.people}
  onPeople={(people: readonly SeriesPerson[]) => {
    onDraft({ ...draft, people });
  }}
/>
