<script lang="ts">
  import { Search, X } from "@lucide/svelte";
  import { onMount } from "svelte";

  import { beforeNavigate } from "$app/navigation";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { SEARCH_MAX_CHARS } from "#lib/ipc/bindings.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import type { FilterCondition } from "#lib/library/library-listing.ts";
  import { FLOATING_GLASS } from "#lib/navigation/tab-bar.ts";
  import { AndroidMotion } from "#lib/page/android-motion.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { ROW_FOCUS_RING } from "#lib/components/ui/item/looks.ts";

  import { CONDITION_LABELS } from "./condition-labels";
  import {
    keepSearchInputFocus,
    returnSearchInputFocus,
  } from "./condition-focus";
  import { followConditionReflow } from "./condition-reflow.svelte";
  import ConditionChips from "./ConditionChips.svelte";
  import { isComposing } from "./composition";
  import { searchOpening } from "./search-opening";
  import { ANDROID_SEARCH_VIEW, type FilterPlace } from "./search-look";

  const SEARCH_ICON_SIZE = 20;
  const CLEAR_ICON_SIZE = 14;
  const ANDROID_CLEAR_ICON_SIZE = 24;

  let {
    text,
    conditions,
    filterPlace,
    onType,
    onCompose,
    onRemove,
    onClear,
    onEscape,
    listId,
    activeId,
    hasChoices,
    onKey,
    input = $bindable(null),
  }: {
    text: string;
    conditions: readonly FilterCondition[];
    filterPlace: FilterPlace;
    onType: (
      typed: string,
      caret: number,
    ) => { text: string; caret: number } | undefined;
    onCompose: (typed: string) => void;
    onRemove: (condition: FilterCondition) => void;
    onClear: () => void;
    onEscape: () => void;
    listId: string | undefined;
    activeId: string | undefined;
    hasChoices: boolean;
    onKey: (event: KeyboardEvent) => boolean;
    input?: HTMLInputElement | null;
  } = $props();

  const android = new AndroidPhone();
  const fieldClass = $derived(
    android.isOn
      ? ANDROID_SEARCH_VIEW.field
      : `flex-1 gap-sm rounded-search-field border-2 border-border bg-card px-md block-search-field min-inline-none focus-within:border-accent large:rounded-card large:ps-search-field-inline large:pe-md large:block-search-field-wide ios:max-medium:gap-native-search-field-gap ios:max-medium:block-native-toolbar-button ios:max-medium:focus-within:focus-ring android:gap-md android:rounded-full android:border-0 android:bg-android-container-high android:block-touch-target macos:in-toolbar:ms-auto macos:in-toolbar:flex-none macos:in-toolbar:rounded-input-group macos:in-toolbar:border macos:in-toolbar:border-input-group-edge macos:in-toolbar:bg-input-group macos:in-toolbar:shadow-raised macos:in-toolbar:block-shadcn-control macos:in-toolbar:inline-library-search-toolbar ${FLOATING_GLASS}`,
  );
  const platform = currentPlatform();
  const isMac = platform === "macos";
  const hasTokens = $derived(filterPlace === "token" && conditions.length > 0);
  const canClear = $derived(text !== "" || hasTokens);

  let group = $state<HTMLDivElement | null>(null);
  let composing = $state(false);

  followConditionReflow(() => ({
    root: filterPlace === "row" ? null : group,
    conditions,
    isComposing: composing,
  }));

  const motion = new AndroidMotion("navigation");
  let isKeyHeld = false;

  beforeNavigate(() => {
    searchOpening.leave(isKeyHeld);
  });

  onMount(() => {
    input?.setSelectionRange(text.length, text.length);
    if (group !== null) {
      searchOpening.arrive(group, motion.allowed);
    }
  });

  /** Takes the field's words, putting back what the query kept of them with the caret beside the same letter. */
  function commit(field: HTMLInputElement): void {
    const typed = field.value;
    const kept = onType(typed, field.selectionStart ?? typed.length);
    if (kept !== undefined && kept.text !== typed) {
      field.value = kept.text;
      field.setSelectionRange(kept.caret, kept.caret);
    }
  }

  function typeIn(event: Event & { currentTarget: HTMLInputElement }): void {
    const field = event.currentTarget;
    if (composing || (event instanceof InputEvent && event.isComposing)) {
      onCompose(field.value);
      return;
    }
    commit(field);
  }

  function endComposition(
    event: CompositionEvent & { currentTarget: HTMLInputElement },
  ): void {
    if (composing) {
      composing = false;
      commit(event.currentTarget);
    }
  }

  /** Ends an input method's composition without taking its words, since one left running puts them back after they are cleared. */
  function abandonComposition(): void {
    if (composing) {
      composing = false;
      input?.blur();
    }
  }

  function clear(): void {
    abandonComposition();
    onClear();
    input?.focus();
  }

  function keyDown(event: KeyboardEvent): void {
    if (isComposing(event)) {
      return;
    }
    if (onKey(event)) {
      event.preventDefault();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      onEscape();
      return;
    }
    const last = conditions.at(-1);
    if (event.key === "Backspace" && text === "" && last !== undefined) {
      event.preventDefault();
      onRemove(last);
    }
  }
</script>

<svelte:window
  onkeydowncapture={() => {
    isKeyHeld = true;
  }}
  onkeyupcapture={() => {
    isKeyHeld = false;
  }}
  onpointerdowncapture={() => {
    isKeyHeld = false;
  }}
/>

<InputGroup bind:ref={group} class={fieldClass}>
  {#if platform === "android" && !android.isOn}
    <Icon name="search" size={SEARCH_ICON_SIZE} class="shrink-0 text-muted" />
  {:else if platform !== "android"}
    <Search
      size={SEARCH_ICON_SIZE}
      aria-hidden="true"
      class="shrink-0 ios:max-medium:block-native-icon ios:max-medium:inline-native-icon android:text-muted"
    />
  {/if}
  {#if hasTokens}
    <div
      role="group"
      aria-label={m.search_conditions()}
      class="flex snap-x scrollbar-none items-center gap-sm overflow-x-auto min-inline-none"
    >
      {#each conditions as condition (condition)}
        <button
          type="button"
          aria-label={m.search_remove_condition({
            condition: CONDITION_LABELS[condition](),
          })}
          class="flex shrink-0 snap-start items-center rounded-full bg-native-button-primary px-native-search-token-inline text-native-notice-label/native-notice-label font-native-notice-label tracking-native-notice-label text-native-on-button-primary min-block-native-search-token {ROW_FOCUS_RING} focus-visible:outline-native-on-button-primary"
          data-condition-reflow="condition"
          onpointerdown={(event) => {
            keepSearchInputFocus(event, input);
          }}
          onclick={(event) => {
            returnSearchInputFocus(event, input);
            onRemove(condition);
          }}
        >
          {CONDITION_LABELS[condition]()}
        </button>
      {/each}
    </div>
  {:else if conditions.length > 0 && filterPlace === "field"}
    <ConditionChips
      {conditions}
      {onRemove}
      {input}
      look={platform === "android" ? "material" : "field"}
      class={android.isOn
        ? "-me-sm max-inline-2/3 min-inline-none"
        : isMac
          ? "scrollbar-none flex-nowrap overflow-x-auto max-inline-1/2 min-inline-none"
          : "shrink-0 flex-nowrap"}
    />
  {/if}
  <Input
    bind:ref={input}
    type="search"
    role={listId === undefined ? undefined : "combobox"}
    aria-controls={listId}
    aria-expanded={listId === undefined ? undefined : hasChoices}
    aria-autocomplete={listId === undefined ? undefined : "list"}
    aria-activedescendant={listId === undefined ? undefined : activeId}
    data-arrival-focus
    data-condition-reflow="query"
    aria-label={m.search_field()}
    placeholder={m.search_field()}
    maxlength={SEARCH_MAX_CHARS}
    autocorrect="off"
    autocapitalize="none"
    spellcheck="false"
    value={text}
    class={[
      "no-search-cancel text-body ios:max-medium:self-stretch ios:max-medium:text-native-search-field/native-search-field ios:max-medium:font-native-search-field ios:max-medium:tracking-native-search-field",
      platform !== "android" && "large:text-search-wide",
      hasTokens && "shrink-0 basis-1/2",
    ]}
    oncompositionstart={() => {
      composing = true;
    }}
    oncompositionend={endComposition}
    oninput={typeIn}
    onkeydown={keyDown}
  />
  {#if canClear}
    <Tooltip
      label={m.search_clear()}
      type="button"
      aria-label={m.search_clear()}
      onpointerdown={(event: PointerEvent) => {
        keepSearchInputFocus(event, input);
      }}
      onclick={clear}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="icon"
          class={android.isOn
            ? ANDROID_SEARCH_VIEW.clearAtEdge
            : "relative shrink-0 bg-chip text-muted block-search-clear inline-search-clear large:hidden touch:before:absolute touch:before:block-touch-target touch:before:inline-touch-target"}
        >
          {#if android.isOn}
            <Icon name="x" size={ANDROID_CLEAR_ICON_SIZE} />
          {:else if platform === "android"}
            <Icon name="x" size={CLEAR_ICON_SIZE} />
          {:else}
            <X size={CLEAR_ICON_SIZE} strokeWidth={2.5} aria-hidden="true" />
          {/if}
        </Button>
      {/snippet}
    </Tooltip>
  {/if}
  <Kbd aria-hidden="true" class="hidden large:inline macos:in-toolbar:hidden">
    {m.search_escape_key()}
  </Kbd>
</InputGroup>
