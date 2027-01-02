<script lang="ts">
  import type { ChangeKind, VersionNotes } from "#lib/ipc/bindings.ts";
  import { currentPlatform, interfaceOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { FLUSH_LIST_HEADING } from "#lib/settings/android-flush-look.ts";
  import IosGroup from "#lib/settings/IosGroup.svelte";

  import { changeGroups } from "./change-groups.ts";
  import { CHANGE_LINE, CHANGE_LIST } from "./change-list-look.ts";
  import NotesCard from "./NotesCard.svelte";

  let { notes }: { notes: VersionNotes } = $props();

  const HEADINGS = {
    breaking: m.whats_new_breaking_in,
    sec: m.whats_new_sec_in,
    feat: m.whats_new_feat_in,
    perf: m.whats_new_perf_in,
    fix: m.whats_new_fix_in,
  } satisfies Record<ChangeKind, (inputs: { version: string }) => string>;

  const ui = interfaceOf(currentPlatform());
  const idPrefix = $props.id();
  const groups = $derived(changeGroups(notes));
</script>

{#snippet changes(summaries: readonly string[])}
  <ul
    dir="ltr"
    class="{CHANGE_LIST} ps-lg android:max-medium:ps-none ios-grouped:px-2xl ios-grouped:py-sm"
  >
    {#each summaries as summary, index (index)}
      <li lang="en" dir="ltr" class={CHANGE_LINE}>{summary}</li>
    {/each}
  </ul>
{/snippet}

{#each groups as { kind, summaries } (kind)}
  {const headingId = $derived(`${idPrefix}-${kind}`)}
  {#if ui === "ios"}
    <IosGroup heading={HEADINGS[kind]({ version: notes.version })} {headingId}>
      {@render changes(summaries)}
    </IosGroup>
  {:else if ui === "desktop"}
    <NotesCard
      heading={HEADINGS[kind]({ version: notes.version })}
      place="page"
      {summaries}
    />
  {:else}
    <section data-settings-group aria-labelledby={headingId}>
      <h2 id={headingId} class={FLUSH_LIST_HEADING}>
        {HEADINGS[kind]({ version: notes.version })}
      </h2>
      {@render changes(summaries)}
    </section>
  {/if}
{/each}
