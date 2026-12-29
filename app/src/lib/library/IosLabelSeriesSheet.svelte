<script lang="ts">
  import { Plus, Tag, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { getAbortSignal, untrack } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { SheetBar } from "#lib/components/ui/drawer/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import { touchResponse } from "#lib/haptics/touch-response.ts";
  import { commands, type SeriesLabels } from "#lib/ipc/bindings.ts";
  import { failureTitleOf } from "#lib/notices/notice-failure.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import type { SeriesId } from "#lib/series/series-id.ts";

  import { GROUPED_GROUP_LOOK } from "./group-look";
  import { labelConfirmation } from "./label-confirmation.ts";
  import { afterRemoval, LabelDraft } from "./label-draft.svelte";
  import InlineProblem from "./InlineProblem.svelte";
  import { getLabelFailures, isTagsChanged } from "./label-failures.svelte.ts";
  import { focusFieldWhenNothingToPick } from "./label-focus";
  import { REAL_LABEL_NAMES, standInLabelNames } from "./label-names";
  import type { LabelsFrom } from "./series-selection";

  const ICON_SIZE = 20;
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

  const suggestedLabelId = $props.id();
  const count = $derived(series.length);
  const draft = new LabelDraft(() => count);
  const confirmLabel = labelConfirmation(draft);
  const failures = getLabelFailures();
  const screenshotMode = getScreenshotMode();
  const names = $derived(
    screenshotMode.isOn ? standInLabelNames() : REAL_LABEL_NAMES,
  );
  let isSaving = $state(false);
  let newCategory = $state("");
  let newTag = $state("");
  let tagField = $state<HTMLInputElement | null>(null);
  let categoryField = $state<HTMLInputElement | null>(null);
  let sheet = $state<HTMLElement | null>(null);
  let editorSession: AbortSignal | undefined;
  let problem = $state<{ readonly message: string; readonly at: string }>();
  const editorState = $derived(
    JSON.stringify([draft.changes(), newCategory, newTag]),
  );

  $effect(() => {
    if (problem !== undefined && problem.at !== editorState) {
      problem = undefined;
    }
  });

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
      isSaving = false;
      clearFields();
      void load(picked, openedFrom, signal);
    });
  });

  $effect(() => {
    if (screenshotMode.isOn) {
      clearFields();
    }
  });

  function clearFields(): void {
    newCategory = "";
    newTag = "";
  }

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
            categories: categoryField,
            tags: tagField,
          },
    );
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
      isSaving
    ) {
      return;
    }
    const respond = touchResponse();
    isSaving = true;
    problem = undefined;
    try {
      const changes = draft.changes(
        screenshotMode.isOn
          ? undefined
          : { category: newCategory, tag: newTag },
      );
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
        isSaving = false;
      }
    }
  }

  function close(): void {
    isOpen = false;
  }
</script>

<Dialog.Root bind:open={isOpen}>
  <ModalContent
    bind:ref={sheet}
    onOpenAutoFocus={focusSheet}
    phoneClass=""
    phoneHeight="large"
    phoneGround="grouped"
    wideClass="inset-none m-auto flex flex-col overflow-hidden rounded-panel border border-dialog-edge bg-dialog text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit"
    onDismiss={close}
  >
    <SheetBar
      title={m.library_labels_title()}
      closeLabel={m.library_close()}
      actionLabel={m.library_labels_done()}
      isActionPrimary
      isActionDisabled={draft.labels === undefined || isSaving}
      onClose={close}
      onAction={() => {
        void apply();
      }}
    />
    <div
      class="flex flex-1 flex-col gap-xl overflow-y-auto pbs-sm pbe-sheet-bottom min-block-none"
    >
      <Dialog.Description class={GROUPED_GROUP_LOOK.section}>
        <span
          class="ps-lg text-native-group-footer/native-group-footer text-muted"
        >
          {m.library_labels_for({ count })}
        </span>
      </Dialog.Description>
      {#if problem !== undefined}
        <div class={GROUPED_GROUP_LOOK.section}>
          <InlineProblem message={problem.message} class="ps-lg" />
        </div>
      {/if}
      <section class={["flex flex-col", GROUPED_GROUP_LOOK.section]}>
        <h3 class={GROUPED_GROUP_LOOK.heading}>{m.library_categories()}</h3>
        <div class={GROUPED_GROUP_LOOK.group}>
          {#each draft.labels?.categories ?? [] as held (held.category.id)}
            {const choice = $derived(draft.choiceOf(held))}
            <label class="flex items-center gap-md py-sm">
              <Checkbox
                disabled={isSaving}
                class={[
                  "rounded-full aria-checked:border-transparent aria-checked:bg-native-button-primary",
                  choice === "some" &&
                    "border-transparent bg-native-button-primary",
                ]}
                bind:checked={
                  () => choice === "all",
                  (isChecked: boolean) => {
                    if (!isChecked) {
                      newCategory = afterRemoval(
                        newCategory,
                        held.category.name,
                      );
                    }
                    draft.choices[held.category.id] = isChecked
                      ? "all"
                      : "none";
                  }
                }
                indeterminate={choice === "some"}
                aria-label={choice === "some"
                  ? `${names.category(held.category)} ${m.library_in_some({ holding: held.holding, count })}`
                  : names.category(held.category)}
              />
              <span class="flex flex-col">
                <span
                  class="text-native-row-title/native-row-title tracking-native-row-title"
                >
                  {names.category(held.category)}
                </span>
                {#if choice === "some"}
                  <span
                    class="text-native-group-footer/native-group-footer text-muted"
                  >
                    {m.library_in_some({ holding: held.holding, count })}
                  </span>
                {/if}
              </span>
            </label>
          {/each}
          {#each draft.created as name (name)}
            <label
              class="flex items-center gap-md py-sm"
              {@attach confirmLabel("category", name)}
            >
              <Checkbox
                disabled={isSaving}
                class="rounded-full aria-checked:border-transparent aria-checked:bg-native-button-primary"
                bind:checked={
                  () => true,
                  () => {
                    newCategory = afterRemoval(newCategory, name);
                    draft.created = draft.created.filter(
                      (each) => each !== name,
                    );
                  }
                }
                aria-label={names.draftCategory(name)}
              />
              <span
                class="text-native-row-title/native-row-title tracking-native-row-title"
              >
                {names.draftCategory(name)}
              </span>
            </label>
          {/each}
          {#if !screenshotMode.isOn}
            <div
              class="flex items-center gap-md text-muted block-native-target"
            >
              <Plus size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
              <Input
                disabled={draft.labels === undefined || isSaving}
                bind:ref={categoryField}
                value={newCategory}
                oninput={(
                  event: Event & { currentTarget: HTMLInputElement },
                ) => {
                  newCategory = event.currentTarget.value;
                }}
                aria-label={m.library_new_category()}
                placeholder={m.library_new_category()}
                class="text-native-row-title/native-row-title tracking-native-row-title"
                onkeydown={(event: KeyboardEvent) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    draft.addCategory(newCategory);
                    newCategory = "";
                  }
                }}
              />
            </div>
          {/if}
        </div>
      </section>
      <section class={["flex flex-col", GROUPED_GROUP_LOOK.section]}>
        <h3 class={GROUPED_GROUP_LOOK.heading}>{m.library_tags()}</h3>
        <div class={GROUPED_GROUP_LOOK.group}>
          {#if !screenshotMode.isOn}
            <div
              class="flex items-center gap-md text-muted block-native-target"
            >
              <Tag size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
              <Input
                disabled={draft.labels === undefined || isSaving}
                bind:ref={tagField}
                value={newTag}
                oninput={(
                  event: Event & { currentTarget: HTMLInputElement },
                ) => {
                  newTag = event.currentTarget.value;
                }}
                aria-label={m.library_add_tag()}
                placeholder={m.library_add_tag()}
                class="text-native-row-title/native-row-title tracking-native-row-title"
                onkeydown={(event: KeyboardEvent) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    draft.addTag(newTag);
                    newTag = "";
                  }
                }}
              />
            </div>
          {/if}
          {#if draft.tagsShown.length > 0}
            <ul class="flex flex-wrap gap-sm py-sm">
              {#each draft.tagsShown as { tag, holding } (tag)}
                <li
                  {@attach confirmLabel("tag", tag)}
                  class="flex items-center gap-2xs rounded-full bg-chip ps-md pe-xs text-small font-medium block-search-chip max-inline-full min-inline-none"
                >
                  <span class="truncate">
                    {holding >= count
                      ? names.tag(tag)
                      : m.library_tag_on_some({
                          tag: names.tag(tag),
                          holding,
                          count,
                        })}
                  </span>
                  <Button
                    type="button"
                    disabled={isSaving}
                    look="icon"
                    aria-label={m.library_remove_tag({ tag: names.tag(tag) })}
                    class="shrink-0 block-chip-remove inline-chip-remove touch:touch-target-around"
                    onclick={() => {
                      newTag = afterRemoval(newTag, tag);
                      draft.removeTag(tag);
                    }}
                  >
                    <X
                      size={REMOVE_ICON_SIZE}
                      strokeWidth={2.5}
                      aria-hidden="true"
                    />
                  </Button>
                </li>
              {/each}
            </ul>
          {/if}
          {#if draft.suggested.length > 0}
            <div class="flex flex-col gap-sm py-sm">
              <span
                id={suggestedLabelId}
                class="text-native-group-footer/native-group-footer text-muted"
              >
                {m.library_suggested_tags()}
              </span>
              <div
                role="group"
                aria-labelledby={suggestedLabelId}
                class="flex flex-wrap gap-sm"
              >
                {#each draft.suggested as tag (tag)}
                  <Button
                    type="button"
                    disabled={isSaving}
                    aria-label={m.library_add_named_tag({
                      tag: names.tag(tag),
                    })}
                    class="flex items-center gap-xs rounded-full bg-chip px-md text-small font-medium text-foreground block-search-chip max-inline-full touch:touch-target-around"
                    onclick={() => {
                      draft.addTag(tag);
                    }}
                  >
                    <Plus
                      size={REMOVE_ICON_SIZE}
                      aria-hidden="true"
                      class="shrink-0"
                    />
                    <span class="truncate">{names.tag(tag)}</span>
                  </Button>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      </section>
    </div>
  </ModalContent>
</Dialog.Root>
