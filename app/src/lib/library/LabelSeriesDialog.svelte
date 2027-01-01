<script lang="ts">
  import { Plus, Tag, Tags, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { getAbortSignal, untrack } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import {
    alertLook,
    ANDROID_DIALOG_TITLE,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { LINUX_FIELD } from "#lib/components/ui/input/linux-field.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import {
    OUTLINED_FIELD_CONTROL,
    OutlinedField,
  } from "#lib/components/ui/outlined-field/index.ts";
  import { touchResponse } from "#lib/haptics/touch-response.ts";
  import { commands, type SeriesLabels } from "#lib/ipc/bindings.ts";
  import {
    ROW_SUBTITLE_MUTED_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { ANDROID_FILTER_CHIP_LOOK } from "./filter-chip-look";
  import HeaderBadge from "#lib/page/HeaderBadge.svelte";
  import { IPAD_SHEET } from "#lib/page/plates.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { failureTitleOf } from "#lib/notices/notice-failure.ts";
  import { m } from "#lib/paraglide/messages.js";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import type { SeriesId } from "#lib/series/series-id.ts";

  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import { labelConfirmation } from "./label-confirmation.ts";
  import { LabelDraft } from "./label-draft.svelte";
  import { LabelEditing } from "./label-editing.svelte.ts";
  import IosLabelSeriesSheet from "./IosLabelSeriesSheet.svelte";
  import InlineProblem from "./InlineProblem.svelte";
  import { getLabelFailures, isTagsChanged } from "./label-failures.svelte.ts";
  import { REAL_LABEL_NAMES, standInLabelNames } from "./label-names";
  import { focusFieldWhenNothingToPick } from "./label-focus";
  import type { LabelsFrom } from "./series-selection";
  import {
    ANDROID_FILTER_HEADING,
    ANDROID_FILTER_SHEET,
    ANDROID_SUGGESTION_CHIP,
    FILTER_SETTING_LABEL_TYPE,
  } from "./filter-sheet-look";

  const ICON_SIZE = 16;
  const REMOVE_ICON_SIZE = 12;

  let {
    isOpen = $bindable(false),
    series,
    from,
    onApplied,
  }: {
    isOpen?: boolean;
    series: readonly SeriesId[];
    from: LabelsFrom;
    onApplied?: () => void;
  } = $props();

  const count = $derived(series.length);
  const editing = new LabelEditing(() => count);
  const { draft } = editing;
  const confirmLabel = labelConfirmation(draft);
  const failures = getLabelFailures();
  let sheet = $state<HTMLElement | null>(null);
  let editorSession: AbortSignal | undefined;
  let problem = $state<{ readonly message: string; readonly at: string }>();
  const editorState = $derived(
    JSON.stringify([draft.changes(), editing.newCategory, editing.newTag]),
  );

  $effect(() => {
    if (problem !== undefined && problem.at !== editorState) {
      problem = undefined;
    }
  });

  const screenshotMode = getScreenshotMode();
  const names = $derived(
    screenshotMode.isOn ? standInLabelNames() : REAL_LABEL_NAMES,
  );
  const idBase = $props.id();
  const suggestedLabelId = `${idBase}-suggested`;
  const categoryFieldId = `${idBase}-category`;
  const tagFieldId = `${idBase}-tag`;
  const platform = currentPlatform();
  const isAndroid = platform === "android";
  const isIos = platform === "ios";
  const actionOrder = alertLook(platform).actionOrder;
  const ANDROID_ROW =
    "flex flex-row-reverse items-center justify-between gap-lg py-native-row-block ps-lg pe-xl";
  const ANDROID_CHECK_ROOM =
    "m-[calc((var(--spacing-native-button)-var(--spacing-checkbox))/2)]";
  const IPAD_PANEL = `${IPAD_SHEET} block-fit inline-dialog max-block-dialog-limit`;
  const GROUPED = { "data-ground": "grouped" } as const;
  const SHARED_FIELD = `gap-sm rounded-control border border-border bg-background px-md text-muted block-pointer-button focus-within:border-accent touch:block-touch-target ${LINUX_FIELD}`;

  const PANEL =
    "inset-none m-auto flex flex-col overflow-hidden rounded-panel bg-dialog text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit";
  const PHONE_SHEET = {
    ios: "",
    android: "inset-bs-large-sheet-top block-auto",
    other: "inset-bs-sheet-top block-auto",
  } as const;
  const look = isAndroid
    ? {
        heading: ANDROID_FILTER_HEADING,
        rows: "flex flex-col",
        name: ROW_TITLE_TYPE,
        note: ROW_SUBTITLE_MUTED_TYPE,
        field: "ms-lg me-xl",
        tags: "ps-lg pe-xl",
      }
    : {
        heading: "text-small font-semibold",
        rows: "flex flex-col divide-y divide-border",
        name: "text-body",
        note: "text-detail text-muted",
        field: "",
        tags: "",
      };

  function rowClass(isWide: boolean): string {
    if (isAndroid) {
      return `${ANDROID_ROW} ${isWide ? "min-block-touch-target" : "min-block-native-row"}`;
    }
    return "flex items-center gap-md py-sm";
  }

  function bodyClass(isWide: boolean): string {
    if (isAndroid) {
      return isWide ? "ps-sm pbs-xl" : "";
    }
    return isWide ? "gap-md p-lg linux:p-xl" : "gap-md px-sheet-inline pbs-md";
  }

  function footClass(isWide: boolean): string {
    if (isAndroid) {
      return isWide ? "px-xl pbs-lg pbe-xl" : ANDROID_FILTER_SHEET.foot;
    }
    return isWide
      ? "px-lg pbe-lg linux:px-xl linux:pbe-xl"
      : "border-bs border-border px-sheet-inline pbs-md pbe-sheet-bottom";
  }

  $effect(() => {
    if (!isOpen) {
      return;
    }
    const signal = getAbortSignal();
    editorSession = signal;
    const picked = [...series];
    const openedFrom = from;
    untrack(() => {
      failures.open(signal);
      problem = undefined;
      draft.load(undefined);
      editing.isSaving = false;
      editing.clearFields();
      void load(picked, openedFrom, signal);
    });
  });

  $effect(() => {
    if (screenshotMode.isOn) {
      editing.clearFields();
    }
  });

  async function read(
    picked: SeriesId[],
    signal: AbortSignal,
  ): Promise<SeriesLabels | undefined> {
    const loaded = await commands.seriesLabels(picked);
    if (signal.aborted) {
      return undefined;
    }
    if (loaded.status !== "ok") {
      failures.report(loaded.error, signal);
      isOpen = false;
      return undefined;
    }
    return loaded.data;
  }

  async function load(
    picked: SeriesId[],
    openedFrom: LabelsFrom,
    signal: AbortSignal,
  ): Promise<void> {
    const labels = await read(picked, signal);
    if (labels === undefined) {
      return;
    }
    draft.load(labels);
    focusFieldWhenNothingToPick(labels, openedFrom, () =>
      signal.aborted || sheet !== document.activeElement
        ? { categories: null, tags: null }
        : {
            categories: editing.categoryField,
            tags: editing.tagField,
          },
    );
  }

  function takeCategory(): void {
    editing.takeCategory();
  }

  function takeTag(): void {
    editing.takeTag();
  }

  function close(): void {
    isOpen = false;
  }

  function focusSheet(event: Event): void {
    event.preventDefault();
    sheet?.focus();
  }

  function say(message: string): void {
    problem = { message, at: editorState };
  }

  function isCurrentSession(session: AbortSignal): boolean {
    return editorSession === session && !session.aborted;
  }

  async function apply(): Promise<void> {
    const session = editorSession;
    if (
      session === undefined ||
      !isCurrentSession(session) ||
      draft.labels === undefined ||
      editing.isSaving
    ) {
      return;
    }
    const respond = touchResponse();
    editing.isSaving = true;
    problem = undefined;
    try {
      const changes = screenshotMode.isOn
        ? draft.changes()
        : editing.changesWithTyped();
      const applied = await commands.labelSeries([...series], changes);
      if (applied.status !== "ok") {
        if (isTagsChanged(applied.error) && isCurrentSession(session)) {
          const labels = await read([...series], session);
          if (labels !== undefined) {
            draft.reload(labels);
            say(m.library_tags_changed());
          }
        } else if (isCurrentSession(session)) {
          const message = failureTitleOf(
            applied.error,
            m.library_labels_failed(),
          );
          if (message !== undefined) {
            say(message);
          }
        } else {
          failures.report(applied.error, session);
        }
      } else if (isOpen && isCurrentSession(session)) {
        if (LabelDraft.hasChanges(changes)) {
          respond("confirm");
        }
        isOpen = false;
        onApplied?.();
      }
    } finally {
      if (isCurrentSession(session)) {
        editing.isSaving = false;
      }
    }
  }
</script>

<Dialog.Root bind:open={isOpen}>
  <ModalContent
    bind:ref={sheet}
    onOpenAutoFocus={focusSheet}
    wideClass={isIos
      ? IPAD_PANEL
      : isAndroid
        ? `${PANEL} border-none`
        : `${PANEL} border border-dialog-edge`}
    wideOverlayClass={isIos ? "bg-native-scrim" : ""}
    phoneHeight={isIos ? "large" : "fit"}
    phoneGround={isIos ? "grouped" : "plain"}
    phoneClass={PHONE_SHEET[isIos ? "ios" : isAndroid ? "android" : "other"]}
    onDismiss={close}
    {...isIos ? GROUPED : {}}
  >
    {#snippet children(view)}
      {#if isIos}
        <IosLabelSeriesSheet
          {editing}
          {count}
          {names}
          {confirmLabel}
          problem={problem?.message}
          offersTyping={!screenshotMode.isOn}
          {categoryFieldId}
          {tagFieldId}
          {suggestedLabelId}
          onClose={close}
          onDone={() => {
            void apply();
          }}
        />
      {:else}
        <div
          class={[
            "flex flex-1 flex-col overflow-y-auto min-block-none",
            bodyClass(view === "wide"),
          ]}
        >
          {#if isAndroid}
            <div class={ANDROID_FILTER_SHEET.header}>
              <DialogTitle
                class={view === "wide"
                  ? ANDROID_DIALOG_TITLE
                  : ANDROID_FILTER_SHEET.title}
              >
                {m.library_labels_title()}
              </DialogTitle>
            </div>
            <Dialog.Description
              class="{ROW_SUBTITLE_MUTED_TYPE} ps-lg pe-lg pbe-sm"
            >
              {m.library_labels_for({ count })}
            </Dialog.Description>
          {:else}
            <div class="flex items-start gap-md">
              <HeaderBadge icon={Tags} look="header-accent" />
              <div class="flex flex-col gap-2xs">
                <DialogTitle
                  class="text-title font-bold linux:text-dialog-title"
                >
                  {m.library_labels_title()}
                </DialogTitle>
                <Dialog.Description class="text-detail text-muted">
                  {m.library_labels_for({ count })}
                </Dialog.Description>
              </div>
            </div>
          {/if}
          {#if problem !== undefined}
            <InlineProblem
              message={problem.message}
              class={isAndroid ? "ps-lg pe-lg" : undefined}
            />
          {/if}
          <section class="flex flex-col">
            <h3 class={look.heading}>
              {m.library_categories()}
            </h3>
            <div class={look.rows}>
              {#each draft.labels?.categories ?? [] as held (held.category.id)}
                {const { category, holding } = $derived(held)}
                {const choice = $derived(draft.choiceOf(held))}
                <label class={rowClass(view === "wide")}>
                  <Checkbox
                    class={isAndroid && view !== "wide"
                      ? ANDROID_CHECK_ROOM
                      : ""}
                    disabled={editing.isSaving}
                    bind:checked={
                      () => choice === "all",
                      (isChecked: boolean) => {
                        editing.choose(held, isChecked);
                      }
                    }
                    indeterminate={choice === "some"}
                    aria-label={choice === "some"
                      ? `${names.category(category)} ${m.library_in_some({ holding, count })}`
                      : names.category(category)}
                  />
                  <span
                    class="flex flex-1 flex-col wrap-anywhere min-inline-none"
                  >
                    <span class={look.name}>
                      {names.category(category)}
                    </span>
                    {#if choice === "some"}
                      <span class={look.note}>
                        {m.library_in_some({ holding, count })}
                      </span>
                    {/if}
                  </span>
                </label>
              {/each}
              {#each draft.created as name (name)}
                <label
                  class={rowClass(view === "wide")}
                  {@attach confirmLabel("category", name)}
                >
                  <Checkbox
                    class={isAndroid && view !== "wide"
                      ? ANDROID_CHECK_ROOM
                      : ""}
                    disabled={editing.isSaving}
                    bind:checked={
                      () => true,
                      () => {
                        editing.dropCreated(name);
                      }
                    }
                    aria-label={names.draftCategory(name)}
                  />
                  <span
                    class={["flex-1 wrap-anywhere min-inline-none", look.name]}
                  >
                    {names.draftCategory(name)}
                  </span>
                </label>
              {/each}
            </div>
            {#if !screenshotMode.isOn && isAndroid}
              <OutlinedField
                label={m.library_new_category()}
                labelFor={categoryFieldId}
                labelClass={view === "wide" ? "bg-dialog" : "bg-native-sheet"}
                isEmpty={editing.newCategory === ""}
                class={[look.field, view === "wide" && "mbs-sm"]}
              >
                {@render categoryInput(OUTLINED_FIELD_CONTROL)}
                {#snippet trailing()}
                  {@render addButton(editing.newCategory, takeCategory)}
                {/snippet}
              </OutlinedField>
            {:else if !screenshotMode.isOn}
              <InputGroup class={["mbs-sm", SHARED_FIELD]}>
                <Plus size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
                {@render categoryInput(
                  "text-small text-foreground touch:text-body",
                  m.library_new_category(),
                )}
              </InputGroup>
            {/if}
          </section>
          <section class="flex flex-col gap-sm">
            <h3 class={look.heading}>
              {m.library_tags()}
            </h3>
            {#if !screenshotMode.isOn && isAndroid}
              <OutlinedField
                label={m.library_add_tag()}
                labelFor={tagFieldId}
                labelClass={view === "wide" ? "bg-dialog" : "bg-native-sheet"}
                isEmpty={editing.newTag === ""}
                class={look.field}
              >
                {@render tagInput(OUTLINED_FIELD_CONTROL)}
                {#snippet trailing()}
                  {@render addButton(editing.newTag, takeTag)}
                {/snippet}
              </OutlinedField>
            {:else if !screenshotMode.isOn}
              <InputGroup class={SHARED_FIELD}>
                <Tag size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
                {@render tagInput(
                  "text-small text-foreground touch:text-body",
                  m.library_add_tag(),
                )}
              </InputGroup>
            {/if}
            {#if draft.tagsShown.length > 0}
              <ul class={["flex flex-wrap gap-sm", look.tags]}>
                {#each draft.tagsShown as { tag, holding } (tag)}
                  <li
                    {@attach confirmLabel("tag", tag)}
                    class={[
                      "max-inline-full min-inline-none",
                      isAndroid
                        ? cn(
                            ANDROID_FILTER_CHIP_LOOK.chip,
                            "flex items-center",
                            holding >= count &&
                              "bg-native-accent-soft text-native-on-button-secondary inset-ring-0",
                          )
                        : [
                            "flex items-center gap-2xs rounded-control border ps-sm pe-2xs text-small font-medium block-search-chip",
                            holding >= count
                              ? "border-transparent bg-chip"
                              : "border-border bg-card",
                          ],
                    ]}
                  >
                    <span class="flex gap-xs min-inline-none">
                      <span class="truncate">{names.tag(tag)}</span>
                      {#if holding < count}
                        <span class="shrink-0">
                          {m.library_tag_holding({ holding, count })}
                        </span>
                      {/if}
                    </span>
                    <Button
                      type="button"
                      disabled={editing.isSaving}
                      look="icon"
                      aria-label={m.library_remove_tag({ tag: names.tag(tag) })}
                      class={[
                        "shrink-0",
                        isAndroid
                          ? ANDROID_FILTER_CHIP_LOOK.remove
                          : "block-chip-remove inline-chip-remove touch:touch-target-around",
                      ]}
                      onclick={() => {
                        editing.dropTag(tag);
                      }}
                    >
                      <X
                        size={isAndroid
                          ? ANDROID_FILTER_CHIP_LOOK.removeSize
                          : REMOVE_ICON_SIZE}
                        strokeWidth={2.5}
                        aria-hidden="true"
                      />
                    </Button>
                  </li>
                {/each}
              </ul>
            {/if}
            {#if draft.suggested.length > 0}
              <div
                class={isAndroid
                  ? "flex flex-col gap-sm ps-lg pe-xl"
                  : "flex flex-wrap items-center gap-sm"}
              >
                <span
                  id={suggestedLabelId}
                  class={isAndroid
                    ? FILTER_SETTING_LABEL_TYPE
                    : "text-detail text-muted"}
                >
                  {m.library_suggested_tags()}
                </span>
                <div
                  role="group"
                  aria-labelledby={suggestedLabelId}
                  class={isAndroid ? "flex flex-wrap gap-sm" : "contents"}
                >
                  {#each draft.suggested as tag (tag)}
                    <Button
                      type="button"
                      disabled={editing.isSaving}
                      look="outline"
                      aria-label={m.library_add_named_tag({
                        tag: names.tag(tag),
                      })}
                      class={isAndroid
                        ? ANDROID_SUGGESTION_CHIP.chip
                        : "flex items-center gap-xs rounded-control px-sm text-small font-medium block-search-chip max-inline-full touch:touch-target-around"}
                      onclick={() => {
                        draft.addTag(tag);
                      }}
                    >
                      <Plus
                        size={isAndroid
                          ? ANDROID_SUGGESTION_CHIP.plusSize
                          : REMOVE_ICON_SIZE}
                        aria-hidden="true"
                        class={isAndroid
                          ? ANDROID_SUGGESTION_CHIP.plus
                          : "shrink-0"}
                      />
                      <span class="truncate">{names.tag(tag)}</span>
                    </Button>
                  {/each}
                </div>
              </div>
            {/if}
          </section>
          <NoticeRoom />
        </div>
        <div
          class={["flex gap-sm", footClass(view === "wide")]}
          {@attach marksActionRow}
        >
          {#each actionOrder as action (action)}
            {#if action === "cancel"}
              {#if view === "wide" && !isAndroid}
                <Button
                  type="button"
                  look="dialog-secondary"
                  class="flex-1"
                  onclick={close}
                >
                  {m.library_cancel()}
                </Button>
              {/if}
            {:else}
              <Button
                type="button"
                {...isAndroid
                  ? { variant: "primary", size: "large" }
                  : { look: "dialog-primary" }}
                class={isAndroid ? "inline-full" : "flex-1"}
                disabled={draft.labels === undefined || editing.isSaving}
                onClickPromise={apply}
              >
                {m.library_labels_done()}
              </Button>
            {/if}
          {/each}
        </div>
      {/if}
    {/snippet}
  </ModalContent>
</Dialog.Root>

{#snippet categoryInput(className: string, name?: string)}
  <Input
    id={categoryFieldId}
    disabled={draft.labels === undefined || editing.isSaving}
    bind:ref={editing.categoryField}
    value={editing.newCategory}
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      editing.newCategory = event.currentTarget.value;
    }}
    aria-label={name}
    placeholder={m.library_new_category()}
    class={className}
    onkeydown={(event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        takeCategory();
      }
    }}
  />
{/snippet}

{#snippet tagInput(className: string, name?: string)}
  <Input
    id={tagFieldId}
    disabled={draft.labels === undefined || editing.isSaving}
    bind:ref={editing.tagField}
    value={editing.newTag}
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      editing.newTag = event.currentTarget.value;
    }}
    aria-label={name}
    placeholder={m.library_add_tag()}
    class={className}
    onkeydown={(event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        takeTag();
      }
    }}
  />
{/snippet}

{#snippet addButton(typed: string, onAdd: () => void)}
  {#if typed.trim() !== ""}
    <Button
      type="button"
      variant="plain"
      iconOnly
      disabled={editing.isSaving}
      label={m.library_add_named_tag({ tag: typed.trim() })}
      class="m-xs shrink-0 self-center text-accent"
      onmousedown={(event: MouseEvent) => {
        event.preventDefault();
      }}
      onclick={onAdd}
    >
      <Icon name="plus" />
    </Button>
  {/if}
{/snippet}
