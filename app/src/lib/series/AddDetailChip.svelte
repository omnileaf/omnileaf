<script lang="ts">
  import { Plus } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";

  import { type AddingTag, isLeftByReader } from "./adding-tag.svelte.ts";
  import { ignoreRepeatedPress } from "./chip-removal.ts";
  import {
    ANDROID_ADD_CHIP,
    ANDROID_ADD_CHIP_PLUS,
    ANDROID_CHIP_CROSS_SIZE,
    ANDROID_DETAIL_CHIP,
    DETAIL_CHIP,
    GROUPED_DETAIL_CHIP,
  } from "./detail-chip.ts";
  import { MACOS_TYPING_FIELD } from "./detail-field.ts";
  import {
    SHEET_ADD_ROW,
    SHEET_ADD_ROW_FIELD,
    SHEET_ADD_ROW_ICON_SIZE,
    SHEET_ADD_ROW_LEAD,
    SHEET_ADD_ROW_TYPING,
  } from "./sheet-field-look.ts";

  const ICON_SIZE = 16;
  const MACOS_ICON_SIZE = 12;
  const TYPING_CHIP =
    "flex-none rounded-shadcn-control border border-accent bg-transparent px-md text-label min-block-detail-chip touch:text-body";

  let {
    label,
    isGrouped = false,
    isAndroid = false,
    isMacos = false,
    isSheet = false,
    id,
    adding,
    onAdd = () => undefined,
    onPress,
    ref = $bindable(),
  }: {
    label: string;
    isGrouped?: boolean;
    isAndroid?: boolean;
    isMacos?: boolean;
    isSheet?: boolean;
    id?: string;
    adding?: AddingTag;
    onAdd?: (name: string) => void;
    onPress: () => void;
    ref?: HTMLElement | undefined;
  } = $props();

  const typing: Snippet<[AddingTag, string]> = typingInput;
  const plusColumn: Snippet = plusColumnIcon;

  function add(tag: AddingTag): void {
    const name = tag.name.trim();
    tag.close();
    if (name !== "") {
      onAdd(name);
    }
  }

  async function addOnLeaving(
    tag: AddingTag,
    field: HTMLInputElement,
  ): Promise<void> {
    if (await isLeftByReader(field)) {
      add(tag);
    }
  }

  function focusOnShow(field: HTMLInputElement): void {
    field.focus();
  }
</script>

{#snippet typingInput(tag: AddingTag, className: string)}
  <Input
    {id}
    value={tag.name}
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      tag.name = event.currentTarget.value;
    }}
    aria-label={label}
    placeholder={label}
    class={className}
    {@attach focusOnShow}
    onkeydown={(event: KeyboardEvent) => {
      if (event.key === "Enter") {
        event.preventDefault();
        add(tag);
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        tag.close();
      }
    }}
    onblur={(event: FocusEvent & { currentTarget: HTMLInputElement }) => {
      void addOnLeaving(tag, event.currentTarget);
    }}
  />
{/snippet}

{#snippet plusColumnIcon()}
  <span class={SHEET_ADD_ROW_LEAD}>
    <Plus size={SHEET_ADD_ROW_ICON_SIZE} aria-hidden="true" />
  </span>
{/snippet}

{#if isSheet && adding?.isOpen}
  <div class={SHEET_ADD_ROW_TYPING} data-typing-row>
    {@render plusColumn()}
    {@render typing(adding, SHEET_ADD_ROW_FIELD)}
  </div>
{:else if isSheet}
  <button
    bind:this={ref}
    type="button"
    class={SHEET_ADD_ROW}
    onkeydown={ignoreRepeatedPress}
    onclick={onPress}
  >
    {@render plusColumn()}
    {label}
  </button>
{:else if adding?.isOpen}
  {@render typing(adding, isMacos ? MACOS_TYPING_FIELD : TYPING_CHIP)}
{:else if isMacos}
  <Button
    bind:ref={
      () => ref ?? null,
      (element: HTMLElement | null) => {
        ref = element ?? undefined;
      }
    }
    type="button"
    variant="secondary"
    size="small"
    onkeydown={ignoreRepeatedPress}
    onclick={onPress}
  >
    <Plus size={MACOS_ICON_SIZE} aria-hidden="true" />
    {label}
  </Button>
{:else}
  <button
    bind:this={ref}
    type="button"
    class={cn(
      DETAIL_CHIP,
      "pe-md",
      isGrouped && GROUPED_DETAIL_CHIP,
      isAndroid && ANDROID_DETAIL_CHIP,
      isAndroid && ANDROID_ADD_CHIP,
    )}
    onkeydown={ignoreRepeatedPress}
    onclick={onPress}
  >
    {#if isAndroid}
      <Icon
        name="plus"
        size={ANDROID_CHIP_CROSS_SIZE}
        class={ANDROID_ADD_CHIP_PLUS}
      />
    {:else}
      <Plus size={ICON_SIZE} aria-hidden="true" />
    {/if}
    {label}
  </button>
{/if}
