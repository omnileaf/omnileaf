<script lang="ts">
  import { Plus, Tag, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import type { Attachment } from "svelte/attachments";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { SheetBar } from "#lib/components/ui/drawer/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { GROUPED_GROUP_LOOK } from "./group-look";
  import InlineProblem from "./InlineProblem.svelte";
  import type { LabelKind } from "./label-draft.svelte.ts";
  import type { LabelEditing } from "./label-editing.svelte.ts";
  import type { LabelNames } from "./label-names";

  const ICON_SIZE = 20;
  const REMOVE_ICON_SIZE = 12;

  let {
    editing,
    count,
    names,
    confirmLabel,
    problem,
    offersTyping,
    categoryFieldId,
    tagFieldId,
    suggestedLabelId,
    onClose,
    onDone,
  }: {
    editing: LabelEditing;
    count: number;
    names: LabelNames;
    confirmLabel: (kind: LabelKind, name: string) => Attachment<HTMLElement>;
    problem: string | undefined;
    offersTyping: boolean;
    categoryFieldId: string;
    tagFieldId: string;
    suggestedLabelId: string;
    onClose: () => void;
    onDone: () => void;
  } = $props();

  const draft = $derived(editing.draft);
</script>

<SheetBar
  title={m.library_labels_title()}
  closeLabel={m.library_close()}
  actionLabel={m.library_labels_done()}
  isActionPrimary
  isActionDisabled={draft.labels === undefined || editing.isSaving}
  {onClose}
  onAction={onDone}
/>
<div
  class="flex flex-1 flex-col gap-xl overflow-y-auto pbs-sm pbe-sheet-bottom min-block-none"
>
  <Dialog.Description class={GROUPED_GROUP_LOOK.section}>
    <span class="ps-lg text-native-group-footer/native-group-footer text-muted">
      {m.library_labels_for({ count })}
    </span>
  </Dialog.Description>
  {#if problem !== undefined}
    <div class={GROUPED_GROUP_LOOK.section}>
      <InlineProblem message={problem} class="ps-lg" />
    </div>
  {/if}
  <section class={["flex flex-col", GROUPED_GROUP_LOOK.section]}>
    <h3 class={GROUPED_GROUP_LOOK.heading}>{m.library_categories()}</h3>
    <div class={GROUPED_GROUP_LOOK.group}>
      {#each draft.labels?.categories ?? [] as held (held.category.id)}
        {const choice = $derived(draft.choiceOf(held))}
        <label
          class="flex items-center gap-md py-native-row-block min-block-native-row"
        >
          <Checkbox
            disabled={editing.isSaving}
            class={[
              "rounded-full border-muted aria-checked:border-transparent aria-checked:bg-native-button-primary",
              choice === "some" &&
                "border-transparent bg-native-button-primary",
            ]}
            bind:checked={
              () => choice === "all",
              (isChecked: boolean) => {
                editing.choose(held, isChecked);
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
          class="flex items-center gap-md py-native-row-block min-block-native-row"
          {@attach confirmLabel("category", name)}
        >
          <Checkbox
            disabled={editing.isSaving}
            class="rounded-full border-muted aria-checked:border-transparent aria-checked:bg-native-button-primary"
            bind:checked={
              () => true,
              () => {
                editing.dropCreated(name);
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
      {#if offersTyping}
        <div class="flex items-center gap-md text-muted block-native-target">
          <Plus size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
          <Input
            disabled={draft.labels === undefined || editing.isSaving}
            id={categoryFieldId}
            bind:ref={editing.categoryField}
            value={editing.newCategory}
            oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
              editing.newCategory = event.currentTarget.value;
            }}
            aria-label={m.library_new_category()}
            placeholder={m.library_new_category()}
            class="text-native-row-title/native-row-title tracking-native-row-title"
            onkeydown={(event: KeyboardEvent) => {
              if (event.key === "Enter") {
                event.preventDefault();
                editing.takeCategory();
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
      {#if offersTyping}
        <div class="flex items-center gap-md text-muted block-native-target">
          <Tag size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
          <Input
            disabled={draft.labels === undefined || editing.isSaving}
            id={tagFieldId}
            bind:ref={editing.tagField}
            value={editing.newTag}
            oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
              editing.newTag = event.currentTarget.value;
            }}
            aria-label={m.library_add_tag()}
            placeholder={m.library_add_tag()}
            class="text-native-row-title/native-row-title tracking-native-row-title"
            onkeydown={(event: KeyboardEvent) => {
              if (event.key === "Enter") {
                event.preventDefault();
                editing.takeTag();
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
                disabled={editing.isSaving}
                look="icon"
                aria-label={m.library_remove_tag({ tag: names.tag(tag) })}
                class="shrink-0 block-chip-remove inline-chip-remove touch:touch-target-around"
                onclick={() => {
                  editing.dropTag(tag);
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
                disabled={editing.isSaving}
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
