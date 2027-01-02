<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import {
    GROUPED_FOOTNOTE,
    GROUPED_FOOTNOTE_TYPE,
  } from "#lib/library/group-look.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import {
    OUTLINED_FIELD_MULTILINE_CONTROL,
    OutlinedField,
  } from "#lib/components/ui/outlined-field/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import type { SeriesDetails } from "#lib/ipc/bindings.ts";
  import type { UndoOffer } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { drawAndroidListsWith } from "#lib/settings/android-list-look.svelte.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import {
    type DetailDraft,
    type EditableField,
    isEdited,
    isLeftEmpty,
    withFileValue,
  } from "./detail-edits.ts";
  import {
    backToFileTitle,
    chipLabel,
    fileValuesWording,
    removeChipLabel,
    removeFromRoleLabel,
    useFileLabel,
  } from "./detail-wording.ts";
  import { type PersonChip, personChips, withoutChip } from "./person-chips.ts";
  import AddDetailChip from "./AddDetailChip.svelte";
  import type { AddingPerson } from "./adding-person.svelte.ts";
  import type { AddingTag } from "./adding-tag.svelte.ts";
  import type { EditedCover } from "./edited-cover.svelte.ts";
  import { focusAfterRemoval, ignoreRepeatedPress } from "./chip-removal.ts";
  import AndroidDetailUndo from "./AndroidDetailUndo.svelte";
  import AdultMarkCheckbox from "./AdultMarkCheckbox.svelte";
  import {
    ANDROID_CHIP_CROSS_SIZE,
    ANDROID_CHIP_REMOVE,
    ANDROID_DETAIL_CHIP,
    ANDROID_INPUT_CHIP,
    DETAIL_CHIP,
    GROUPED_DETAIL_CHIP,
    MACOS_CHIP_CROSS,
    MACOS_CHIP_CROSS_SIZE,
    MACOS_DETAIL_CHIP,
  } from "./detail-chip.ts";
  import {
    MACOS_DETAIL_NOTE,
    MACOS_ONE_LINE_FIELD,
    MACOS_TALL_FIELD,
  } from "./detail-field.ts";
  import DetailCover from "./DetailCover.svelte";
  import DetailBox from "./DetailBox.svelte";
  import DetailFieldHead from "./DetailFieldHead.svelte";
  import LockedAdultMark from "./LockedAdultMark.svelte";
  import SheetSwitchRow from "./SheetSwitchRow.svelte";
  import {
    SHEET_CHIP_CROSS,
    SHEET_CHIP_CROSS_SIZE,
    SHEET_CHIP_ROW,
    SHEET_DETAIL_CHIP,
    SHEET_FIELD_CARD,
    SHEET_LIST_CARD,
    SHEET_SUMMARY_TEXT,
    SHEET_SWITCH_CARD,
    SHEET_TITLE_TEXT,
  } from "./sheet-field-look.ts";

  const PEOPLE_SHOWN_FIRST = 8;
  const ICON_SIZE = 16;
  const FIELD = "flex flex-col gap-sm py-md";
  const GROUPED_FIELD = "flex flex-col gap-sm";
  const MACOS_FIELD = "grid grid-cols-detail-row items-start gap-x-sm gap-y-xs";
  const MACOS_FROM_FILE = `col-start-2 ${MACOS_DETAIL_NOTE}`;
  const MACOS_CHIPS = "col-start-2 flex flex-wrap gap-native-detail-chip-gap";
  const MACOS_ADULT_ROW = "grid grid-cols-detail-row gap-x-sm";
  const CHIPS = "flex flex-wrap items-center gap-sm";
  const FROM_FILE = "text-label text-foreground/80";
  const GROUPED_FIELD_BOX = "border-0 bg-transparent p-none";
  const ANDROID_NOTE =
    "text-native-group-footer/native-group-footer tracking-native-group-footer text-muted";
  const ANDROID_FROM_FILE = `px-lg pbs-xs ${ANDROID_NOTE}`;
  const ANDROID_TEXT_FIELD = "flex flex-col";
  const ANDROID_PLACES = {
    page: { ground: "bg-background", switchRow: "-mx-lg inline-auto" },
    sheet: { ground: "bg-native-sheet", switchRow: "-mx-lg inline-auto" },
    dialog: { ground: "bg-dialog", switchRow: "-mx-xl px-xl inline-auto" },
  } as const;
  const ANDROID_FIELD_TRAIL = "absolute -mbs-px -me-px inset-bs-sm inset-e-xs";

  let {
    id,
    details,
    countsAgeRatings,
    draft,
    cover,
    adding,
    addingTag,
    isGrouped = false,
    isAndroid = false,
    place = "page",
    isSheet = false,
    isMacos = false,
    onDraft,
    offerUndo,
    onRemoved,
  }: {
    /** The caller keeps the fields' ids, by which a window that crosses a width finds the one typed in again. */
    id: string;
    details: SeriesDetails;
    countsAgeRatings: boolean;
    draft: DetailDraft;
    /** Absent where a cover can't be changed yet. */
    cover?: EditedCover | undefined;
    adding: AddingPerson;
    addingTag: AddingTag;
    isGrouped?: boolean;
    isAndroid?: boolean;
    /** What Android's form lies on, whose ground its floating labels keep and whose edges its switch row reaches. */
    place?: keyof typeof ANDROID_PLACES;
    isSheet?: boolean;
    isMacos?: boolean;
    onDraft: (draft: DetailDraft) => void;
    offerUndo: (offer: UndoOffer) => void;
    onRemoved: (name: string) => void;
  } = $props();

  drawAndroidListsWith({
    get isOn() {
      return isAndroid;
    },
  });
  const androidPlace = $derived(ANDROID_PLACES[place]);
  const fromFileClass = $derived(
    isSheet
      ? GROUPED_FOOTNOTE
      : isGrouped
        ? ["ps-lg", GROUPED_FOOTNOTE_TYPE]
        : isAndroid
          ? ANDROID_FROM_FILE
          : isMacos
            ? MACOS_FROM_FILE
            : FROM_FILE,
  );
  const fieldClass = $derived(
    isSheet
      ? "flex flex-col"
      : isMacos
        ? MACOS_FIELD
        : isGrouped || isAndroid
          ? GROUPED_FIELD
          : FIELD,
  );
  const textFieldClass = $derived(isAndroid ? ANDROID_TEXT_FIELD : fieldClass);
  const listFromFileClass = $derived(isAndroid ? ANDROID_NOTE : fromFileClass);
  const fieldCardClass = $derived(isSheet ? SHEET_FIELD_CARD : undefined);
  const listCardClass = $derived(isSheet ? SHEET_LIST_CARD : undefined);
  const switchCardClass = $derived(isSheet ? SHEET_SWITCH_CARD : undefined);
  const titleTextClass = $derived(
    isSheet ? SHEET_TITLE_TEXT : isGrouped && GROUPED_FIELD_BOX,
  );
  const summaryTextClass = $derived(
    isSheet ? SHEET_SUMMARY_TEXT : isGrouped && GROUPED_FIELD_BOX,
  );
  const sectionClass = $derived(
    isGrouped
      ? "flex flex-col gap-xl"
      : isAndroid
        ? "flex flex-col gap-lg"
        : isMacos
          ? "flex flex-col gap-md"
          : "flex flex-col divide-y divide-border overflow-hidden rounded-card border border-border bg-card px-lg py-xs linux:border-0 linux:shadow-card-rest",
  );
  const chipExtras = $derived(
    cn(
      isSheet ? SHEET_DETAIL_CHIP : isGrouped && GROUPED_DETAIL_CHIP,
      isAndroid && ANDROID_DETAIL_CHIP,
      isMacos && MACOS_DETAIL_CHIP,
    ),
  );
  const chipsClass = $derived(
    isSheet ? SHEET_CHIP_ROW : isMacos ? MACOS_CHIPS : CHIPS,
  );
  const crossSize = $derived(
    isSheet
      ? SHEET_CHIP_CROSS_SIZE
      : isAndroid
        ? ANDROID_CHIP_CROSS_SIZE
        : isMacos
          ? MACOS_CHIP_CROSS_SIZE
          : ICON_SIZE,
  );
  const crossClass = $derived(
    isSheet ? SHEET_CHIP_CROSS : isMacos ? MACOS_CHIP_CROSS : undefined,
  );
  const removesByCross = $derived(isAndroid);
  const adultMark: Snippet = markAdult;
  const cross: Snippet = crossIcon;
  const removable: Snippet<[string, string, () => void]> = removableChip;
  const titleField: Snippet = titleArea;
  const summaryField: Snippet = summaryArea;
  const isAdultLocked = $derived(details.isRatedAdult && countsAgeRatings);
  const adultNote = $derived(
    !details.isRatedAdult
      ? m.edit_details_mark_adult_note()
      : isMacos
        ? m.edit_details_mark_adult_ratings_off_box()
        : m.edit_details_mark_adult_ratings_off(),
  );
  const setAdult = (isMarkedAdult: boolean): void => {
    onDraft({ ...draft, isMarkedAdult });
  };
  const toggleAdult = (): void => {
    setAdult(!draft.isMarkedAdult);
  };
  const tagAdder: Snippet = addTagChip;
  const personAdder: Snippet = addPersonChip;
  let addTagButton = $state<HTMLElement>();
  let isShowingEveryone = $state(false);
  let peopleChips = $state<HTMLElement>();
  let tagChips = $state<HTMLElement>();

  const edited = $derived({
    title: isEdited("title", details, draft),
    people: isEdited("people", details, draft),
    tags: isEdited("tags", details, draft),
    summary: isEdited("summary", details, draft),
  });
  const isShowingFirstPeople = $derived(
    !isShowingEveryone && draft.people.length > PEOPLE_SHOWN_FIRST,
  );
  const chipsShown = $derived(
    personChips(draft.people).filter(
      ({ at }) => !isShowingFirstPeople || at < PEOPLE_SHOWN_FIRST,
    ),
  );

  function listedFromFile(
    field: "people" | "tags",
    values: readonly string[],
  ): string | undefined {
    if (!edited[field]) {
      return m.edit_details_from_file();
    }
    return values.length === 0 ? undefined : fileValuesWording(values);
  }

  const fromFile = $derived({
    title: isLeftEmpty("title", draft)
      ? m.edit_details_title_left_empty({ value: details.title.fromFile })
      : edited.title
        ? m.edit_details_from_file_quoted({ value: details.title.fromFile })
        : m.edit_details_file_title(),
    people: listedFromFile(
      "people",
      personChips(details.people.fromFile).map(chipLabel),
    ),
    tags: listedFromFile("tags", details.tags.fromFile),
    summary:
      isLeftEmpty("summary", draft) && details.summary.fromFile !== null
        ? m.edit_details_summary_left_empty()
        : !edited.summary
          ? m.edit_details_from_file()
          : details.summary.fromFile === null
            ? undefined
            : m.edit_details_from_file_quoted({
                value: details.summary.fromFile,
              }),
  });

  function useFile(field: EditableField): void {
    const before = draft;
    onDraft(withFileValue(field, details, draft));
    offerUndo({
      title: backToFileTitle(field),
      undo: () => {
        onDraft({ ...draft, [field]: before[field] });
      },
    });
  }

  function removeChip(chip: PersonChip, shownAt: number): void {
    onDraft({ ...draft, people: withoutChip(draft.people, chip) });
    onRemoved(chipLabel(chip));
    void focusAfterRemoval(
      () => peopleChips,
      shownAt,
      () => adding.button,
    );
  }

  function addTag(tag: string): void {
    if (!draft.tags.includes(tag)) {
      onDraft({ ...draft, tags: [...draft.tags, tag] });
    }
  }

  function removeTag(tag: string, at: number): void {
    onDraft({ ...draft, tags: draft.tags.filter((kept) => kept !== tag) });
    onRemoved(tag);
    void focusAfterRemoval(
      () => tagChips,
      at,
      () => addTagButton,
    );
  }
</script>

{#snippet crossIcon()}
  {#if isAndroid}
    <Icon name="x" size={crossSize} />
  {:else}
    <X size={crossSize} class={crossClass} aria-hidden="true" />
  {/if}
{/snippet}

{#snippet removableChip(
  words: string,
  removeLabel: string,
  onRemove: () => void,
)}
  {#if removesByCross}
    <span class={ANDROID_INPUT_CHIP}>
      {words}
      <button
        type="button"
        data-chip-remove
        aria-label={removeLabel}
        class={ANDROID_CHIP_REMOVE}
        onkeydown={ignoreRepeatedPress}
        onclick={onRemove}
      >
        {@render cross()}
      </button>
    </span>
  {:else}
    <button
      type="button"
      data-chip-remove
      aria-label={removeLabel}
      class={cn(DETAIL_CHIP, "pe-sm", chipExtras)}
      onkeydown={ignoreRepeatedPress}
      onclick={onRemove}
    >
      {words}
      {@render cross()}
    </button>
  {/if}
{/snippet}

{#snippet titleArea()}
  <Textarea
    id="{id}-title"
    rows={1}
    value={draft.title}
    oninput={(event: Event & { currentTarget: HTMLTextAreaElement }) => {
      onDraft({ ...draft, title: event.currentTarget.value });
    }}
    placeholder={details.title.fromFile}
    aria-describedby="{id}-title-file"
    class={[
      !isSheet &&
        !isAndroid &&
        (isMacos
          ? MACOS_ONE_LINE_FIELD
          : "text-body min-block-title-field touch:min-block-touch-target"),
      titleTextClass,
      isAndroid && OUTLINED_FIELD_MULTILINE_CONTROL,
      isAndroid && edited.title && "pe-android-field-trail",
    ]}
  />
{/snippet}

{#snippet summaryArea()}
  <Textarea
    id="{id}-summary"
    rows={3}
    value={draft.summary}
    placeholder={details.summary.fromFile ?? undefined}
    oninput={(event: Event & { currentTarget: HTMLTextAreaElement }) => {
      onDraft({ ...draft, summary: event.currentTarget.value });
    }}
    aria-describedby={fromFile.summary === undefined
      ? undefined
      : `${id}-summary-file`}
    class={[
      !isSheet && (isMacos ? MACOS_TALL_FIELD : "text-body"),
      summaryTextClass,
      isAndroid && OUTLINED_FIELD_MULTILINE_CONTROL,
      isAndroid && "py-lg min-block-android-summary-field",
      isAndroid && edited.summary && "pe-android-field-trail",
    ]}
  />
{/snippet}

{#snippet undoInField(field: EditableField)}
  {#if edited[field]}
    <span class={ANDROID_FIELD_TRAIL}>
      <AndroidDetailUndo
        label={useFileLabel(field)}
        onUndo={() => {
          useFile(field);
        }}
      />
    </span>
  {/if}
{/snippet}

{#snippet titleUndo()}
  {@render undoInField("title")}
{/snippet}

{#snippet summaryUndo()}
  {@render undoInField("summary")}
{/snippet}

{#snippet addTagChip()}
  <AddDetailChip
    bind:ref={addTagButton}
    {isGrouped}
    {isAndroid}
    {isMacos}
    {isSheet}
    label={m.edit_details_add_tag()}
    id="{id}-tag"
    adding={addingTag}
    onAdd={addTag}
    onPress={() => {
      addingTag.open();
    }}
  />
{/snippet}

{#snippet addPersonChip()}
  <AddDetailChip
    bind:ref={adding.button}
    {isGrouped}
    {isAndroid}
    {isMacos}
    {isSheet}
    label={m.edit_details_add_person()}
    onPress={() => {
      adding.open();
    }}
  />
{/snippet}

{#snippet markAdult()}
  {#if isAdultLocked}
    <LockedAdultMark {isSheet} />
  {:else if isSheet}
    <SheetSwitchRow
      label={m.edit_details_mark_adult()}
      description={adultNote}
      isOn={draft.isMarkedAdult}
      onToggle={toggleAdult}
    />
  {:else}
    <SettingSwitch
      label={m.edit_details_mark_adult()}
      description={adultNote}
      isOn={draft.isMarkedAdult}
      onToggle={toggleAdult}
      class={isAndroid ? androidPlace.switchRow : "-mx-lg -mbe-xs inline-auto"}
    />
  {/if}
{/snippet}

<section class={sectionClass}>
  {#if cover !== undefined}
    <DetailCover {id} {cover} {isAndroid} class={fieldClass} />
  {/if}
  <div class={textFieldClass}>
    <DetailFieldHead
      label={m.edit_details_title()}
      labelFor="{id}-title"
      isEdited={edited.title}
      {isAndroid}
      {isSheet}
      {isMacos}
      useFileLabel={useFileLabel("title")}
      onUseFile={() => {
        useFile("title");
      }}
    />
    {#if isAndroid}
      <OutlinedField
        label={m.edit_details_title()}
        labelFor="{id}-title"
        labelClass={androidPlace.ground}
        isEmpty={draft.title === ""}
        trailing={titleUndo}
      >
        {@render titleField()}
      </OutlinedField>
    {:else}
      <DetailBox {isGrouped} cardClass={fieldCardClass}>
        {@render titleField()}
      </DetailBox>
    {/if}
    <p id="{id}-title-file" class={fromFileClass}>{fromFile.title}</p>
  </div>
  <div class={fieldClass}>
    <DetailFieldHead
      label={m.edit_details_people()}
      labelId="{id}-people"
      isEdited={edited.people}
      {isAndroid}
      {isSheet}
      {isMacos}
      useFileLabel={useFileLabel("people")}
      onUseFile={() => {
        useFile("people");
      }}
    />
    <DetailBox {isGrouped} cardClass={listCardClass}>
      {#if !isSheet || chipsShown.length > 0}
        <div
          bind:this={peopleChips}
          role="group"
          aria-labelledby="{id}-people"
          class={chipsClass}
        >
          {#each chipsShown as chip, index (`${String(chip.at)}·${chip.name}·${chip.word ?? ""}`)}
            {@render removable(
              chipLabel(chip),
              removesByCross
                ? removeFromRoleLabel(chip)
                : removeChipLabel(chip),
              () => {
                removeChip(chip, index);
              },
            )}
          {/each}
          {#if isShowingFirstPeople}
            <button
              type="button"
              class={cn(DETAIL_CHIP, "pe-md", chipExtras)}
              onclick={() => {
                isShowingEveryone = true;
              }}
            >
              {m.edit_details_show_all({ count: draft.people.length })}
            </button>
          {/if}
          {#if !isSheet}
            {@render personAdder()}
          {/if}
        </div>
      {/if}
      {#if isSheet}
        {@render personAdder()}
      {/if}
    </DetailBox>
    {#if fromFile.people !== undefined}
      <p class={listFromFileClass}>{fromFile.people}</p>
    {/if}
  </div>
  <div class={fieldClass}>
    <DetailFieldHead
      label={m.edit_details_tags()}
      labelId="{id}-tags"
      isEdited={edited.tags}
      {isAndroid}
      {isSheet}
      {isMacos}
      useFileLabel={useFileLabel("tags")}
      onUseFile={() => {
        useFile("tags");
      }}
    />
    <DetailBox {isGrouped} cardClass={listCardClass}>
      {#if !isSheet || draft.tags.length > 0}
        <div
          bind:this={tagChips}
          role="group"
          aria-labelledby="{id}-tags"
          class={chipsClass}
        >
          {#each draft.tags as tag, index (tag)}
            {@render removable(
              tag,
              m.edit_details_remove_named({ name: tag }),
              () => {
                removeTag(tag, index);
              },
            )}
          {/each}
          {#if !isSheet}
            {@render tagAdder()}
          {/if}
        </div>
      {/if}
      {#if isSheet}
        {@render tagAdder()}
      {/if}
    </DetailBox>
    {#if fromFile.tags !== undefined}
      <p class={listFromFileClass}>{fromFile.tags}</p>
    {/if}
  </div>
  <div class={textFieldClass}>
    <DetailFieldHead
      label={m.edit_details_summary()}
      labelFor="{id}-summary"
      isEdited={edited.summary}
      {isAndroid}
      {isSheet}
      {isMacos}
      isTallField
      useFileLabel={useFileLabel("summary")}
      onUseFile={() => {
        useFile("summary");
      }}
    />
    {#if isAndroid}
      <OutlinedField
        label={m.edit_details_summary()}
        labelFor="{id}-summary"
        labelClass={androidPlace.ground}
        isEmpty={draft.summary === ""}
        restsAtTop
        trailing={summaryUndo}
      >
        {@render summaryField()}
      </OutlinedField>
    {:else}
      <DetailBox {isGrouped} cardClass={fieldCardClass}>
        {@render summaryField()}
      </DetailBox>
    {/if}
    {#if fromFile.summary !== undefined}
      <p id="{id}-summary-file" class={fromFileClass}>{fromFile.summary}</p>
    {/if}
  </div>
  {#if isMacos}
    <div class={MACOS_ADULT_ROW}>
      <AdultMarkCheckbox
        isOn={isAdultLocked || draft.isMarkedAdult}
        isLocked={isAdultLocked}
        note={adultNote}
        onChange={setAdult}
      />
    </div>
  {:else}
    <DetailBox {isGrouped} cardClass={switchCardClass}>
      {@render adultMark()}
    </DetailBox>
  {/if}
</section>
