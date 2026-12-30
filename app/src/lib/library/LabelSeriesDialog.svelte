<script lang="ts">
  import { Plus, Tag, Tags, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { getAbortSignal, untrack } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { alertLook } from "#lib/components/ui/dialog/alert-look.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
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
  import { currentPlatform } from "#lib/page/platform.ts";
  import { failureTitleOf } from "#lib/notices/notice-failure.ts";
  import { m } from "#lib/paraglide/messages.js";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import type { SeriesId } from "#lib/series/series-id.ts";

  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import { AndroidPhone } from "./android-phone.svelte";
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

  const android = new AndroidPhone();
  const screenshotMode = getScreenshotMode();
  const names = $derived(
    screenshotMode.isOn ? standInLabelNames() : REAL_LABEL_NAMES,
  );
  const idBase = $props.id();
  const suggestedLabelId = `${idBase}-suggested`;
  const categoryFieldId = `${idBase}-category`;
  const tagFieldId = `${idBase}-tag`;
  const platform = currentPlatform();
  const isOutlined = platform === "android";
  const isIos = platform === "ios";
  const actionOrder = alertLook(platform).actionOrder;
  const ANDROID_ROW =
    "flex min-block-native-row flex-row-reverse items-center justify-between gap-lg py-native-row-block ps-lg pe-xl";
  const ANDROID_CHECK_ROOM =
    "m-[calc((var(--spacing-native-button)-var(--spacing-checkbox))/2)]";
  const SHARED_FIELD =
    "gap-sm rounded-control border border-border bg-background px-md text-muted block-pointer-button focus-within:border-accent touch:block-touch-target";

  function outlinedFieldClass(isWide: boolean): string {
    return isWide ? "" : "ms-lg me-xl";
  }

  function outlinedLabelClass(isWide: boolean): string {
    return isWide ? "bg-dialog" : "bg-native-sheet";
  }

  function phoneClass(): string {
    if (isIos) {
      return "";
    }
    return android.isOn
      ? "inset-bs-large-sheet-top block-auto"
      : "inset-bs-sheet-top block-auto";
  }

  function rowClass(isWide: boolean): string {
    return android.isOn && !isWide
      ? ANDROID_ROW
      : "flex items-center gap-md py-sm";
  }

  function checkClass(isWide: boolean): string {
    return android.isOn && !isWide ? ANDROID_CHECK_ROOM : "";
  }

  function titleClass(isWide: boolean): string {
    return android.isOn && !isWide ? ROW_TITLE_TYPE : "text-body";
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
    wideClass="inset-none m-auto flex flex-col overflow-hidden rounded-panel border border-dialog-edge bg-dialog text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit"
    phoneHeight={isIos ? "large" : "fit"}
    phoneGround={isIos ? "grouped" : "plain"}
    phoneClass={phoneClass()}
    onDismiss={close}
  >
    {#snippet children(view)}
      {#if isIos && view === "phone"}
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
            view !== "wide" && android.isOn
              ? undefined
              : ["gap-md", view === "wide" ? "p-lg" : "px-sheet-inline pbs-md"],
          ]}
        >
          {#if view !== "wide" && android.isOn}
            <div class={ANDROID_FILTER_SHEET.header}>
              <DialogTitle class={ANDROID_FILTER_SHEET.title}>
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
                <DialogTitle class="text-title font-bold">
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
              class={android.isOn && view !== "wide"
                ? "ps-lg pe-lg"
                : undefined}
            />
          {/if}
          <section class="flex flex-col">
            <h3
              class={android.isOn && view !== "wide"
                ? ANDROID_FILTER_HEADING
                : "text-small font-semibold"}
            >
              {m.library_categories()}
            </h3>
            <div
              class={[
                "flex flex-col",
                !(android.isOn && view !== "wide") && "divide-y divide-border",
              ]}
            >
              {#each draft.labels?.categories ?? [] as held (held.category.id)}
                {const { category, holding } = $derived(held)}
                {const choice = $derived(draft.choiceOf(held))}
                <label class={rowClass(view === "wide")}>
                  <Checkbox
                    class={checkClass(view === "wide")}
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
                  <span class="flex flex-1 flex-col">
                    <span class={titleClass(view === "wide")}>
                      {names.category(category)}
                    </span>
                    {#if choice === "some"}
                      <span
                        class={android.isOn && view !== "wide"
                          ? ROW_SUBTITLE_MUTED_TYPE
                          : "text-detail text-muted"}
                      >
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
                    class={checkClass(view === "wide")}
                    disabled={editing.isSaving}
                    bind:checked={
                      () => true,
                      () => {
                        editing.dropCreated(name);
                      }
                    }
                    aria-label={names.draftCategory(name)}
                  />
                  <span class={["flex-1", titleClass(view === "wide")]}>
                    {names.draftCategory(name)}
                  </span>
                </label>
              {/each}
            </div>
            {#if !screenshotMode.isOn && isOutlined}
              <OutlinedField
                label={m.library_new_category()}
                labelFor={categoryFieldId}
                labelClass={outlinedLabelClass(view === "wide")}
                isEmpty={editing.newCategory === ""}
                class={[
                  view === "wide" && "mbs-sm",
                  outlinedFieldClass(view === "wide"),
                ]}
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
            <h3
              class={android.isOn && view !== "wide"
                ? ANDROID_FILTER_HEADING
                : "text-small font-semibold"}
            >
              {m.library_tags()}
            </h3>
            {#if !screenshotMode.isOn && isOutlined}
              <OutlinedField
                label={m.library_add_tag()}
                labelFor={tagFieldId}
                labelClass={outlinedLabelClass(view === "wide")}
                isEmpty={editing.newTag === ""}
                class={outlinedFieldClass(view === "wide")}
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
              <ul
                class={[
                  "flex flex-wrap gap-sm",
                  android.isOn && view !== "wide" && "ps-lg pe-xl",
                ]}
              >
                {#each draft.tagsShown as { tag, holding } (tag)}
                  <li
                    {@attach confirmLabel("tag", tag)}
                    class={[
                      "max-inline-full min-inline-none",
                      android.isOn && view !== "wide"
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
                        android.isOn && view !== "wide"
                          ? ANDROID_FILTER_CHIP_LOOK.remove
                          : "block-chip-remove inline-chip-remove touch:touch-target-around",
                      ]}
                      onclick={() => {
                        editing.dropTag(tag);
                      }}
                    >
                      <X
                        size={android.isOn && view !== "wide"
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
              {const isAndroidSheet = $derived(android.isOn && view !== "wide")}
              <div
                class={isAndroidSheet
                  ? "flex flex-col gap-sm ps-lg pe-xl"
                  : "flex flex-wrap items-center gap-sm"}
              >
                <span
                  id={suggestedLabelId}
                  class={isAndroidSheet
                    ? FILTER_SETTING_LABEL_TYPE
                    : "text-detail text-muted"}
                >
                  {m.library_suggested_tags()}
                </span>
                <div
                  role="group"
                  aria-labelledby={suggestedLabelId}
                  class={isAndroidSheet ? "flex flex-wrap gap-sm" : "contents"}
                >
                  {#each draft.suggested as tag (tag)}
                    <Button
                      type="button"
                      disabled={editing.isSaving}
                      look="outline"
                      aria-label={m.library_add_named_tag({
                        tag: names.tag(tag),
                      })}
                      class={isAndroidSheet
                        ? ANDROID_SUGGESTION_CHIP.chip
                        : "flex items-center gap-xs rounded-control px-sm text-small font-medium block-search-chip max-inline-full touch:touch-target-around"}
                      onclick={() => {
                        draft.addTag(tag);
                      }}
                    >
                      <Plus
                        size={isAndroidSheet
                          ? ANDROID_SUGGESTION_CHIP.plusSize
                          : REMOVE_ICON_SIZE}
                        aria-hidden="true"
                        class={isAndroidSheet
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
          class={[
            "flex gap-sm",
            view === "wide"
              ? "px-lg pbe-lg"
              : android.isOn
                ? ANDROID_FILTER_SHEET.foot
                : "border-bs border-border px-sheet-inline pbs-md pbe-sheet-bottom",
          ]}
          {@attach marksActionRow}
        >
          {#each actionOrder as action (action)}
            {#if action === "cancel"}
              {#if view === "wide"}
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
                {...view !== "wide" && android.isOn
                  ? { variant: "primary", size: "large" }
                  : { look: "dialog-primary" }}
                class={view !== "wide" && android.isOn
                  ? "inline-full"
                  : "flex-1"}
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
