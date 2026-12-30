<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DropdownMenu,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { SortDirection } from "#lib/ipc/bindings.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { ORDER_LABELS } from "#lib/series/book-listing.ts";
  import type { BooksHeading } from "#lib/series/books-heading.ts";

  import CountLineSearch from "./CountLineSearch.svelte";
  import DirectionMenuContent from "./DirectionMenuContent.svelte";

  const ICON_SIZE = 17;

  let {
    heading,
    direction,
    onDirection,
    search,
    onSearch,
    isFinding,
    onFind,
    onCloseSearch,
    findButton = $bindable(null),
    findField = $bindable(null),
  }: {
    heading: BooksHeading;
    direction: SortDirection;
    onDirection: (direction: SortDirection) => void;
    search: string;
    onSearch: (search: string) => void;
    isFinding: boolean;
    onFind: () => void;
    onCloseSearch: () => void;
    findButton?: HTMLButtonElement | null;
    findField?: HTMLInputElement | null;
  } = $props();

  const lineId = $props.id();
  const fieldId = `${lineId}-find`;
  let isMenuOpen = $state(false);

  $effect(() => {
    if (!isMenuOpen) {
      return undefined;
    }
    return takeBackWithinScreen(() => {
      isMenuOpen = false;
    });
  });
</script>

<div class="flex flex-wrap items-center gap-sm ps-lg min-block-native-button">
  <div
    class="flex grow flex-wrap items-baseline gap-x-sm wrap-break-word inline-min min-inline-none"
  >
    <h2
      class="text-native-row-title/native-row-title font-semibold tracking-native-row-title inline-max max-inline-full"
    >
      {heading.title}
    </h2>
    <p class="text-native-row-subtitle text-muted">
      {heading.line}
    </p>
  </div>
  <div class="ms-auto flex shrink-0 gap-label">
    <Button
      bind:ref={findButton}
      type="button"
      variant="secondary"
      iconOnly
      label={m.series_find_book()}
      aria-expanded={isFinding}
      aria-controls={isFinding ? fieldId : undefined}
      onclick={onFind}
    >
      <Icon name="search" size={ICON_SIZE} />
    </Button>
    <DropdownMenu bind:open={isMenuOpen}>
      <DropdownMenuTrigger>
        {#snippet child({ props })}
          <Button
            {...props}
            variant="secondary"
            iconOnly
            label={m.series_sort({ order: ORDER_LABELS[direction]() })}
          >
            <Icon name="arrow-down-up" size={ICON_SIZE} />
          </Button>
        {/snippet}
      </DropdownMenuTrigger>
      <DirectionMenuContent {direction} {onDirection} />
    </DropdownMenu>
  </div>
</div>
{#if isFinding}
  <CountLineSearch
    bind:field={findField}
    id={fieldId}
    {search}
    {onSearch}
    onClose={onCloseSearch}
  />
{/if}
