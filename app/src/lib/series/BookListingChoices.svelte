<script lang="ts">
  import { ArrowDownUp, Search } from "@lucide/svelte";

  import { type Snippet, tick } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import type { ButtonVariant } from "#lib/components/ui/button/looks.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import {
    ToggleGroup,
    ToggleGroupItem,
  } from "#lib/components/ui/toggle-group/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { SeriesBookListing } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { endsOnBack } from "#lib/page/ends-on-back.svelte.ts";
  import { currentPlatform, type PhonePlatform } from "#lib/page/platform.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import type { ListingChange } from "#lib/series-sections/section-listing.ts";

  import {
    isBooksShown,
    isSortDirection,
    orderLabels,
    ordersOn,
    SHOWN_LABELS,
    type SearchPlace,
    SHOWN_OPTIONS,
  } from "./book-listing";
  import BookSearchBar from "./BookSearchBar.svelte";
  import BooksTools from "./BooksTools.svelte";

  interface PhoneTools {
    readonly variant: ButtonVariant;
    readonly foldsShownWhenCrowded: boolean;
    readonly wrapsShownInEqualRows: boolean;
    readonly tint: string;
  }

  const PHONE_TOOLS: Readonly<Record<PhonePlatform, PhoneTools>> = {
    ios: {
      variant: "secondary",
      foldsShownWhenCrowded: true,
      wrapsShownInEqualRows: false,
      tint: "",
    },
    android: {
      variant: "plain",
      foldsShownWhenCrowded: false,
      wrapsShownInEqualRows: true,
      tint: "text-muted",
    },
  };
  const ICON_SIZE = 16;

  const platform = currentPlatform();
  const isNativeDesktop = platform === "macos" || platform === "windows";
  const width = new WindowWidth();
  const isWide = $derived(width.current === "expanded");
  const showLabelId = $props.id();
  const searchFieldId = `${showLabelId}-search`;
  let searchField = $state<HTMLInputElement | null>(null);

  let findButton = $state<HTMLButtonElement | null>(null);

  async function reveal(): Promise<void> {
    if (isShownReplaced) {
      await closeSearch();
      return;
    }
    isSearching = !isSearching;
    await tick();
    if (isSearching) {
      searchField?.focus();
    }
  }

  async function closeSearch(): Promise<void> {
    isSearching = false;
    if (search !== "") {
      onSearch("");
    }
    await tick();
    findButton?.focus();
  }

  let {
    phone: phonePlatform,
    listing,
    onChoose,
    search,
    onSearch,
    onShownCrowded,
    searchPlace,
    isSearching = $bindable(false),
    head,
    line = "",
    findLabel,
    hasShownChoices = true,
  }: {
    phone: PhonePlatform | undefined;
    listing: SeriesBookListing;
    onChoose: (change: ListingChange) => void;
    search: string;
    onSearch: (search: string) => void;
    onShownCrowded: (isCrowded: boolean) => void;
    searchPlace: SearchPlace;
    isSearching?: boolean;
    head?: Snippet | undefined;
    /** What the list holds, where the row has room for it in place of the choices. */
    line?: string;
    findLabel?: string | undefined;
    hasShownChoices?: boolean;
  } = $props();

  const isShownReplaced = $derived(
    searchPlace === "inPlaceOfShown" && isSearching,
  );

  endsOnBack(
    () =>
      platform === "android" &&
      phonePlatform === undefined &&
      !isWide &&
      isSearching,
    () => {
      void closeSearch();
    },
  );

  const phone =
    platform === "ios" || platform === "android"
      ? PHONE_TOOLS[platform]
      : undefined;

  const order = $derived(orderLabels(phonePlatform)[listing.direction]());
  const orders = $derived(ordersOn(phonePlatform));

  function chooseShown(chosen: string): void {
    if (isBooksShown(chosen)) {
      onChoose({ shown: chosen });
    }
  }

  function chooseDirection(chosen: string): void {
    if (isSortDirection(chosen)) {
      onChoose({ direction: chosen });
    }
  }
</script>

{#snippet shownPopUp()}
  <DropdownMenu>
    <DropdownMenuTrigger>
      {#snippet child({ props })}
        <Button {...props} variant="secondary" class="max-inline-full">
          <span class="truncate min-inline-none">
            {m.series_show_choice({ shown: SHOWN_LABELS[listing.shown]() })}
          </span>
          <Icon name="chevrons-up-down" class="shrink-0" />
        </Button>
      {/snippet}
    </DropdownMenuTrigger>
    <DropdownMenuContent to="main" align="start" class="min-inline-book-menu">
      <DropdownMenuRadioGroup value={listing.shown} onValueChange={chooseShown}>
        {#each SHOWN_OPTIONS as shown (shown)}
          <DropdownMenuRadioItem value={shown}>
            {SHOWN_LABELS[shown]()}
          </DropdownMenuRadioItem>
        {/each}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
{/snippet}

{#snippet phoneShown(tools: PhoneTools)}
  <span id={showLabelId} class="sr-only">{m.series_show()}</span>
  <div class="relative flex-1 min-inline-none">
    <SegmentedControl
      options={SHOWN_OPTIONS}
      labels={SHOWN_LABELS}
      chosen={listing.shown}
      labelledBy={showLabelId}
      size="small"
      isFullWidth
      spansLastRow={tools.wrapsShownInEqualRows}
      fitsOneRowByWidest={tools.wrapsShownInEqualRows}
      segmentClass={[
        "min-inline-native-target",
        phonePlatform === "android" && "max-medium:px-md",
      ]}
      onChoose={chooseShown}
      crowded={tools.foldsShownWhenCrowded ? shownPopUp : undefined}
      onFit={(fitsOneRow: boolean) => {
        onShownCrowded(!fitsOneRow);
      }}
    />
  </div>
{/snippet}

{#snippet phoneFind(tools: PhoneTools)}
  <Button
    bind:ref={findButton}
    type="button"
    variant={isShownReplaced ? "secondary" : tools.variant}
    iconOnly
    label={m.series_find_book()}
    aria-expanded={isSearching}
    aria-controls={isSearching ? searchFieldId : undefined}
    class={["shrink-0", !isShownReplaced && tools.tint]}
    onclick={() => {
      void reveal();
    }}
  >
    <Icon name="search" />
  </Button>
{/snippet}

{#snippet searchBar()}
  <BookSearchBar
    bind:field={searchField}
    id={searchFieldId}
    {search}
    {onSearch}
    onClose={() => {
      void closeSearch();
    }}
  />
{/snippet}

{#snippet sortMenu()}
  <DropdownMenu>
    {#if phonePlatform !== undefined && phone !== undefined}
      <DropdownMenuTrigger>
        {#snippet child({ props })}
          <Button
            {...props}
            variant={phone.variant}
            iconOnly
            label={m.series_sort({ order })}
            class={["shrink-0", phone.tint]}
          >
            <Icon name="arrow-down-up" />
          </Button>
        {/snippet}
      </DropdownMenuTrigger>
    {:else if isNativeDesktop}
      <DropdownMenuTrigger>
        {#snippet child({ props })}
          {#if isWide && platform === "macos"}
            <Button
              {...props}
              variant="secondary"
              aria-label={m.series_sort({ order })}
              class="ms-auto"
            >
              <Icon name="arrow-down-up" />
              <span class="grid">
                {#each orders as { direction, label } (direction)}
                  <span
                    class={[
                      "col-start-1 row-start-1",
                      listing.direction !== direction && "invisible",
                    ]}
                  >
                    {m.series_sort({ order: label() })}
                  </span>
                {/each}
              </span>
              <Icon name="chevron-down" class="shrink-0" />
            </Button>
          {:else}
            <Button
              {...props}
              variant="secondary"
              iconOnly
              label={m.series_sort({ order })}
              class="shrink-0"
            >
              <Icon name="arrow-down-up" />
            </Button>
          {/if}
        {/snippet}
      </DropdownMenuTrigger>
    {:else}
      <Tooltip label={isWide ? undefined : m.series_sort({ order })}>
        {#snippet child({ props: tip })}
          <DropdownMenuTrigger {...tip}>
            {#snippet child({ props })}
              <Button
                {...props}
                look="outline"
                aria-label={m.series_sort({ order })}
                class="flex shrink-0 items-center justify-center gap-sm rounded-shadcn-button font-medium block-touch-target max-expanded:shadow-raised max-expanded:inline-touch-target expanded:ms-auto expanded:rounded-shadcn-button expanded:border-transparent expanded:bg-transparent expanded:px-md expanded:text-small expanded:font-medium expanded:block-pointer-button expanded:hover:bg-hover"
              >
                <ArrowDownUp size={ICON_SIZE} aria-hidden="true" />
                <span class="grid max-expanded:hidden">
                  {#each orders as { direction, label } (direction)}
                    <span
                      class={[
                        "col-start-1 row-start-1",
                        listing.direction !== direction && "invisible",
                      ]}
                    >
                      {m.series_sort({ order: label() })}
                    </span>
                  {/each}
                </span>
              </Button>
            {/snippet}
          </DropdownMenuTrigger>
        {/snippet}
      </Tooltip>
    {/if}
    <DropdownMenuContent to="main" align="end" class="min-inline-book-menu">
      <DropdownMenuRadioGroup
        value={listing.direction}
        onValueChange={chooseDirection}
      >
        {#each orders as { direction, label } (direction)}
          <DropdownMenuRadioItem value={direction}>
            {label()}
          </DropdownMenuRadioItem>
        {/each}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
{/snippet}

{#snippet shownToggles()}
  <ToggleGroup
    aria-label={m.series_show()}
    class="max-expanded:flex-1"
    bind:value={() => listing.shown, chooseShown}
  >
    {#each SHOWN_OPTIONS as shown (shown)}
      <ToggleGroupItem
        value={shown}
        data-label={SHOWN_LABELS[shown]()}
        class="max-expanded:grow"
      >
        {SHOWN_LABELS[shown]()}
      </ToggleGroupItem>
    {/each}
  </ToggleGroup>
{/snippet}

{#if platform === "linux"}
  <BooksTools
    direction={listing.direction}
    {onChoose}
    {search}
    {onSearch}
    bind:isFinding={isSearching}
    {findLabel}
  >
    {#if hasShownChoices}
      {@render shownToggles()}
    {:else}
      <p class="text-small text-muted">{line}</p>
    {/if}
  </BooksTools>
{:else if head !== undefined && phonePlatform !== undefined && phone !== undefined}
  <div class="flex flex-col gap-md">
    <div class="flex items-center gap-sm min-block-native-target">
      {@render head()}
      {@render phoneFind(phone)}
      {@render sortMenu()}
    </div>
    {#if isShownReplaced}
      <div class="flex">{@render searchBar()}</div>
    {:else if hasShownChoices}
      <div class="flex">{@render phoneShown(phone)}</div>
    {/if}
  </div>
{:else}
  <div class="flex flex-wrap items-center gap-sm">
    {#if isShownReplaced}
      {@render searchBar()}
    {:else}
      <InputGroup
        class={[
          "gap-sm rounded-shadcn-control border border-border bg-background px-md text-muted shadow-raised block-pointer-button inline-series-search focus-within:border-accent max-expanded:order-last max-expanded:block-touch-target max-expanded:inline-full windows:rounded-input-group windows:border-input-group-edge windows:border-be-windows-stroke-strong windows:bg-input-group windows:shadow-none windows:focus-within:border-be-2 windows:focus-within:border-be-accent",
          !isSearching && "max-expanded:hidden",
        ]}
      >
        <Search size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
        <Input
          bind:ref={searchField}
          id={searchFieldId}
          type="search"
          aria-label={m.series_find_book()}
          placeholder={m.series_find_book()}
          value={search}
          class="text-small text-foreground max-expanded:text-body android:no-search-cancel"
          oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
            onSearch(event.currentTarget.value);
          }}
        />
      </InputGroup>
    {/if}
    {#if phonePlatform !== undefined && phone !== undefined}
      {#if !isShownReplaced && hasShownChoices}
        {@render phoneShown(phone)}
      {/if}
      {@render phoneFind(phone)}
    {:else if isNativeDesktop}
      {#if hasShownChoices}
        <div
          class="flex items-center gap-sm min-inline-none max-expanded:flex-1"
        >
          <span id={showLabelId} class="text-small text-muted">
            {m.series_show()}
          </span>
          <SegmentedControl
            options={SHOWN_OPTIONS}
            labels={SHOWN_LABELS}
            chosen={listing.shown}
            labelledBy={showLabelId}
            isFullWidth
            hasWindowsLook
            hasEqualColumns
            class="flex-1 min-inline-none"
            onChoose={chooseShown}
          />
        </div>
      {/if}
      {#if !isWide}
        <Button
          type="button"
          variant="secondary"
          iconOnly
          label={m.series_find_book()}
          aria-expanded={isSearching}
          aria-controls={isSearching ? searchFieldId : undefined}
          class="shrink-0"
          onclick={() => {
            void reveal();
          }}
        >
          <Icon name="search" />
        </Button>
      {/if}
    {:else}
      {#if hasShownChoices}
        {@render shownToggles()}
      {/if}
      {#if !isWide}
        <Tooltip
          bind:ref={findButton}
          label={m.series_find_book()}
          type="button"
          aria-label={m.series_find_book()}
          aria-expanded={isSearching}
          aria-controls={isSearching ? searchFieldId : undefined}
          onclick={() => {
            void reveal();
          }}
        >
          {#snippet child({ props })}
            <Button
              {...props}
              look="outline"
              class="flex shrink-0 items-center justify-center rounded-shadcn-button font-medium shadow-raised block-touch-target inline-touch-target"
            >
              <Search size={ICON_SIZE} aria-hidden="true" />
            </Button>
          {/snippet}
        </Tooltip>
      {/if}
    {/if}
    {@render sortMenu()}
  </div>
{/if}
