<script lang="ts">
  import { X } from "@lucide/svelte";
  import { onDestroy, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import { SvelteMap, SvelteSet } from "svelte/reactivity";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import {
    BOOKMARK_NOTE_LIMIT,
    bookmarkNoteText,
  } from "./bookmark-note-drafts.svelte.ts";
  import { AskedImages } from "./asked-images.svelte.ts";
  import { bookmarkNotesLook, IPAD_NOTES_LOOK } from "./bookmark-notes-look.ts";
  import { thumbnailLoads } from "./image-loads.svelte.ts";
  import type { BookmarkNotes } from "./reader-bookmarks.svelte.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";

  let {
    notes,
    pages,
    page,
    pageCount,
    thumbnail,
    pending,
    onJump,
    onRemove,
  }: {
    notes: BookmarkNotes;
    pages: ReadonlySet<number>;
    page: number;
    pageCount: number;
    thumbnail: (page: number) => string | undefined;
    pending: (page: number) => boolean;
    onJump: (page: number) => void;
    onRemove: (page: number) => void;
  } = $props();

  const LABEL_ICON_SIZE = 17;
  const id = $props.id();
  const chrome = getReaderChrome();
  const look = $derived(
    chrome.isOnIpad
      ? IPAD_NOTES_LOOK
      : bookmarkNotesLook(chrome.platform, chrome.settingsWidth),
  );
  const pictures = new AskedImages(thumbnailLoads);
  const saved = $derived([...pages].toSorted((a, b) => a - b));
  const formats = $derived(new Intl.NumberFormat(getLocale()));
  const pageLabel = (index: number): string => formats.format(index + 1);
  type NoteRead =
    | { readonly kind: "loading" }
    | { readonly kind: "read"; readonly text: string | null }
    | { readonly kind: "failed" };
  interface CachedNote {
    readonly version: object | undefined;
    readonly read: NoteRead;
  }
  const stored = new SvelteMap<number, CachedNote>();
  const visible = new SvelteSet<number>();
  const rows = new SvelteMap<Element, number>();
  let observer: IntersectionObserver | undefined;
  onDestroy(() => {
    observer?.disconnect();
    rows.clear();
    stored.clear();
  });

  function observeNote(index: number): Attachment<HTMLElement> {
    return (element) => {
      observer ??= new IntersectionObserver((entries) => {
        for (const entry of entries) {
          const index = rows.get(entry.target);
          if (index === undefined) continue;
          if (entry.isIntersecting) visible.add(index);
          else visible.delete(index);
        }
      });
      rows.set(element, index);
      observer.observe(element);
      return () => {
        observer?.unobserve(element);
        rows.delete(element);
        visible.delete(index);
        stored.delete(index);
      };
    };
  }

  function noteAt(index: number): NoteRead | undefined {
    const cached = stored.get(index);
    return cached?.version === notes.version(index) ? cached?.read : undefined;
  }

  function read(index: number, version: object | undefined): void {
    const loading: CachedNote = { version, read: { kind: "loading" } };
    stored.set(index, loading);
    const isWanted = (): boolean =>
      stored.get(index) === loading &&
      pages.has(index) &&
      (index === page || visible.has(index)) &&
      notes.version(index) === version;
    void notes.read(index, isWanted).then((result) => {
      if (stored.get(index) !== loading || notes.version(index) !== version)
        return;
      if (result === undefined) {
        stored.delete(index);
        return;
      }
      stored.set(index, {
        version,
        read:
          result.status === "ok"
            ? { kind: "read", text: result.data }
            : { kind: "failed" },
      });
    });
  }

  $effect(() => {
    const wanted = new Set([page, ...visible]);
    for (const index of wanted) {
      if (!pages.has(index)) continue;
      const version = notes.version(index);
      const cached = stored.get(index);
      if (cached === undefined || cached.version !== version) {
        untrack(() => {
          read(index, version);
        });
      }
    }
  });

  $effect(() => {
    pictures.askFor(look.showsPictures ? [...visible] : []);
  });

  const draft = $derived(notes.draft(page));
  const savedNote = $derived(noteAt(page));
  const isKept = $derived(pages.has(page));
  const text = $derived(
    draft?.text ?? (savedNote?.kind === "read" ? (savedNote.text ?? "") : ""),
  );
  const trimmed = $derived(bookmarkNoteText(text));
  const length = $derived(Array.from(trimmed).length);
  const showsLength = $derived(
    length >= BOOKMARK_NOTE_LIMIT - look.countsLastLetters,
  );
  const tooLong = $derived(length > BOOKMARK_NOTE_LIMIT);
  const saving = $derived(draft?.status === "saving");
  const canEdit = $derived(
    !notes.isRestoring(page) &&
      (!isKept || draft !== undefined || savedNote?.kind === "read"),
  );
  const canSave = $derived(
    canEdit &&
      !pending(page) &&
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

{#snippet picture(index: number)}
  {const url = $derived(thumbnail(index))}
  {#if url !== undefined}
    <img
      {@attach pictures.freshImage(index)}
      {@attach pictures.loadWhenAsked(index, url)}
      alt=""
      decoding="async"
      draggable="false"
      class="aspect-note-picture shrink-0 rounded-result-cover bg-reader-page object-cover inline-2xl"
    />
  {/if}
{/snippet}

<section class={look.pane} aria-labelledby="{id}-saved">
  <form class={look.form} onsubmit={save}>
    <label for="{id}-note" class={look.label}>
      {#if look.isHeadedByPage}
        <Icon name="bookmark" size={LABEL_ICON_SIZE} />
        {m.reader_bookmark_note_page({ page: pageLabel(page) })}
      {:else}
        {m.reader_bookmark_note_label({ page: pageLabel(page) })}
      {/if}
    </label>
    <Textarea
      id="{id}-note"
      dir="auto"
      rows={3}
      class={look.field}
      aria-label={look.isHeadedByPage
        ? m.reader_bookmark_note_label({ page: pageLabel(page) })
        : undefined}
      value={text}
      disabled={!canEdit || pending(page) || saving}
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
      class={[
        look.note,
        tooLong ? "text-danger" : "text-muted",
        !showsLength && "sr-only",
      ]}
    >
      {m.reader_bookmark_note_limit({
        count: formats.format(length),
        limit: formats.format(BOOKMARK_NOTE_LIMIT),
      })}
    </p>
    {#if draft?.status === "failed"}
      <p role="alert" class={[look.note, "text-danger"]}>
        {m.reader_bookmark_note_save_failed()}
      </p>
    {:else if !canEdit && savedNote?.kind === "failed"}
      <p role="alert" class={[look.note, "text-danger"]}>
        {m.reader_bookmark_note_read_failed()}
      </p>
      <Button
        type="button"
        {...look.textButton}
        class="min-block-native-target min-inline-native-target"
        onclick={() => {
          read(page, notes.version(page));
        }}
      >
        {m.reader_try_again()}
      </Button>
    {/if}
    <div class="flex flex-wrap gap-sm">
      <Button
        type="submit"
        variant={look.saveVariant}
        disabled={!canSave}
        class={["min-block-native-target", look.save]}
      >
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
          {...look.textButton}
          class="min-block-native-target"
          disabled={pending(page) || saving}
          onclick={() => {
            notes.discard(page);
          }}
        >
          {m.reader_bookmark_note_cancel()}
        </Button>
      {/if}
    </div>
  </form>

  <h3 id="{id}-saved" class={look.heading}>
    {m.reader_bookmark_note_saved()}
  </h3>
  {#if saved.length === 0}
    <p class={[look.note, look.empty, "text-muted"]}>
      {m.reader_bookmark_note_empty()}
    </p>
  {:else}
    <ul class={look.list}>
      {#each saved as index (index)}
        {const note = $derived(noteAt(index))}
        {const isUnavailable = $derived(index >= pageCount)}
        <li {@attach observeNote(index)} class={look.row}>
          <button
            type="button"
            class="flex flex-1 items-center gap-sm rounded-control py-sm text-start min-block-native-target min-inline-none focus-visible:outline-2 focus-visible:outline-accent"
            disabled={isUnavailable}
            onclick={() => {
              onJump(index);
            }}
          >
            {#if look.showsPictures && !isUnavailable}
              {@render picture(index)}
            {/if}
            <span class="flex flex-1 flex-col min-inline-none">
              <span class={look.page}>
                {m.reader_bookmark_note_page({ page: pageLabel(index) })}
              </span>
              {#if isUnavailable}
                <span class={[look.note, "text-muted"]}>
                  {m.reader_bookmark_note_page_unavailable()}
                </span>
              {/if}
              {#if note?.kind === "read" && note.text !== null}
                <span
                  dir="auto"
                  class={[
                    look.note,
                    "wrap-anywhere whitespace-pre-wrap text-muted max-inline-full",
                  ]}
                >
                  {note.text}
                </span>
              {/if}
            </span>
          </button>
          <Button
            type="button"
            look="icon"
            iconOnly
            class="shrink-0 min-block-native-target min-inline-native-target"
            label={m.reader_bookmark_note_remove({ page: pageLabel(index) })}
            disabled={pending(index)}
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
