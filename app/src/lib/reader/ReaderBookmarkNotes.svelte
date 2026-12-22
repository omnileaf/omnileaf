<script lang="ts">
  import { X } from "@lucide/svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import {
    BOOKMARK_NOTE_LIMIT,
    bookmarkNoteText,
  } from "./bookmark-note-drafts.svelte.ts";
  import type { BookmarkNotes } from "./reader-bookmarks.svelte.ts";

  let {
    notes,
    pages,
    page,
    pending,
    onJump,
    onRemove,
  }: {
    notes: BookmarkNotes;
    pages: ReadonlySet<number>;
    page: number;
    pending: boolean;
    onJump: (page: number) => void;
    onRemove: (page: number) => void;
  } = $props();

  const id = $props.id();
  const saved = $derived([...pages].toSorted((a, b) => a - b));
  const formats = $derived(new Intl.NumberFormat(getLocale()));
  const pageLabel = (index: number): string => formats.format(index + 1);
  type NoteRead =
    | { readonly kind: "read"; readonly text: string | null }
    | { readonly kind: "failed" };
  const stored = new SvelteMap<number, NoteRead>();
  let readAttempt = $state(0);

  $effect(() => {
    notes.revision();
    const attempt = readAttempt;
    const targets = saved;
    const current = page;
    let active = true;
    const isCurrent = (): boolean => active && attempt === readAttempt;
    stored.clear();
    async function read(): Promise<void> {
      const prior = targets.includes(current) ? [current] : [];
      for (const index of [
        ...prior,
        ...targets.filter((index) => index !== current),
      ]) {
        if (!isCurrent()) {
          return;
        }
        const result = await notes.read(index).catch(() => undefined);
        if (isCurrent()) {
          stored.set(
            index,
            result?.status === "ok"
              ? { kind: "read", text: result.data }
              : { kind: "failed" },
          );
        }
      }
    }
    void read();
    return () => {
      active = false;
      stored.clear();
    };
  });

  const draft = $derived(notes.draft(page));
  const savedNote = $derived(stored.get(page));
  const isKept = $derived(pages.has(page));
  const text = $derived(
    draft?.text ?? (savedNote?.kind === "read" ? (savedNote.text ?? "") : ""),
  );
  const trimmed = $derived(bookmarkNoteText(text));
  const length = $derived(Array.from(trimmed).length);
  const tooLong = $derived(length > BOOKMARK_NOTE_LIMIT);
  const saving = $derived(draft?.status === "saving");
  const canEdit = $derived(
    !isKept || draft !== undefined || savedNote?.kind === "read",
  );
  const canSave = $derived(
    canEdit &&
      !pending &&
      !tooLong &&
      (isKept || trimmed !== "") &&
      draft !== undefined,
  );

  function save(event: SubmitEvent): void {
    event.preventDefault();
    if (canSave) {
      notes.save(page, text);
    }
  }
</script>

<section class="flex flex-col gap-lg" aria-labelledby="{id}-saved">
  <form class="flex flex-col gap-sm min-inline-none" onsubmit={save}>
    <label for="{id}-note" class="text-label font-semibold">
      {m.reader_bookmark_note_label({ page: pageLabel(page) })}
    </label>
    <Textarea
      id="{id}-note"
      dir="auto"
      rows={3}
      value={text}
      disabled={!canEdit || saving}
      aria-describedby="{id}-length"
      aria-invalid={tooLong}
      oninput={(event: Event) => {
        if (event.currentTarget instanceof HTMLTextAreaElement) {
          notes.edit(page, event.currentTarget.value);
        }
      }}
    />
    <p
      id="{id}-length"
      class={["text-caption", tooLong ? "text-danger" : "text-muted"]}
    >
      {m.reader_bookmark_note_limit({
        count: formats.format(length),
        limit: formats.format(BOOKMARK_NOTE_LIMIT),
      })}
    </p>
    {#if draft?.status === "failed"}
      <p role="alert" class="text-caption text-danger">
        {m.reader_bookmark_note_save_failed()}
      </p>
    {:else if !canEdit && savedNote?.kind === "failed"}
      <p role="alert" class="text-caption text-danger">
        {m.reader_bookmark_note_read_failed()}
      </p>
      <Button
        type="button"
        look="quiet"
        onclick={() => {
          readAttempt += 1;
        }}
      >
        {m.reader_try_again()}
      </Button>
    {/if}
    <div class="flex flex-wrap gap-sm">
      <Button type="submit" disabled={!canSave} class="min-block-native-target">
        {#if saving}
          {m.reader_bookmark_note_saving()}
        {:else if isKept}
          {m.reader_bookmark_note_update()}
        {:else}
          {m.reader_bookmark_note_add()}
        {/if}
      </Button>
      {#if draft !== undefined}
        <Button
          type="button"
          look="quiet"
          class="min-block-native-target"
          disabled={saving}
          onclick={() => {
            notes.discard(page);
          }}
        >
          {m.reader_bookmark_note_cancel()}
        </Button>
      {/if}
    </div>
  </form>

  <h3 id="{id}-saved" class="text-label font-semibold">
    {m.reader_bookmark_note_saved()}
  </h3>
  {#if saved.length === 0}
    <p class="text-caption text-muted">{m.reader_bookmark_note_empty()}</p>
  {:else}
    <ul class="divide-y divide-border">
      {#each saved as index (index)}
        {@const note = stored.get(index)}
        <li class="flex items-start gap-sm">
          <button
            type="button"
            class="flex flex-1 flex-col justify-center rounded-control py-sm text-start min-block-native-target min-inline-none focus-visible:outline-2 focus-visible:outline-accent"
            onclick={() => {
              onJump(index);
            }}
          >
            <span class="font-medium">
              {m.reader_bookmark_note_page({ page: pageLabel(index) })}
            </span>
            {#if note?.kind === "read" && note.text !== null}
              <span
                dir="auto"
                class="text-caption wrap-anywhere whitespace-pre-wrap text-muted max-inline-full"
              >
                {note.text}
              </span>
            {/if}
          </button>
          <Button
            type="button"
            look="icon"
            iconOnly
            class="shrink-0 min-block-native-target min-inline-native-target"
            label={m.reader_bookmark_note_remove({ page: pageLabel(index) })}
            disabled={pending}
            onclick={() => {
              onRemove(index);
            }}
          >
            <X size={20} aria-hidden="true" />
          </Button>
        </li>
      {/each}
    </ul>
  {/if}
</section>
