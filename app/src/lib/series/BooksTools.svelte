<script lang="ts">
  import { ArrowDownUp, Search, X } from "@lucide/svelte";

  import { type Snippet, tick } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { LINUX_FIELD } from "#lib/components/ui/input/linux-field.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import type { BooksShown, SortDirection } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { ListingChange } from "#lib/series-sections/section-listing.ts";

  import {
    isBooksShown,
    isSortDirection,
    ORDER_LABELS,
    ORDERS,
    SHOWN_LABELS,
    SHOWN_OPTIONS,
  } from "./book-listing";

  const ICON_SIZE = 16;
  const TOOL =
    "shrink-0 block-touch-target inline-touch-target expanded:block-shadcn-button expanded:inline-shadcn-button";

  let {
    direction,
    onChoose,
    search,
    onSearch,
    isFinding = $bindable(false),
    shownInMenu,
    findLabel = m.series_find_book(),
    children,
  }: {
    direction: SortDirection;
    onChoose: (change: ListingChange) => void;
    search: string;
    onSearch: (search: string) => void;
    isFinding?: boolean;
    /** The books shown now, where the menu is the only place to choose them. */
    shownInMenu?: BooksShown | undefined;
    findLabel?: string | undefined;
    children?: Snippet;
  } = $props();

  const fieldId = $props.id();
  const shownId = `${fieldId}-shown`;
  let field = $state<HTMLInputElement | null>(null);
  let findButton = $state<HTMLElement | null>(null);
  const isFieldShown = $derived(isFinding || search !== "");
  const narrowedTo = $derived(
    shownInMenu === undefined || shownInMenu === "all"
      ? undefined
      : shownInMenu,
  );
  const sortLabel = $derived(
    m.series_sort({ order: ORDER_LABELS[direction]() }),
  );

  export async function closeSearch(): Promise<void> {
    isFinding = false;
    if (search !== "") {
      onSearch("");
    }
    await tick();
    findButton?.focus();
  }

  async function toggleSearch(): Promise<void> {
    if (isFieldShown) {
      await closeSearch();
      return;
    }
    isFinding = true;
    await tick();
    field?.focus();
  }
</script>

<div class="flex flex-col gap-lg">
  <div class="flex items-center gap-sm">
    <div class="flex flex-1 items-center min-inline-none">
      {@render children?.()}
    </div>
    <Tooltip
      bind:ref={findButton}
      label={findLabel}
      type="button"
      aria-label={findLabel}
      aria-expanded={isFieldShown}
      aria-controls={isFieldShown ? fieldId : undefined}
      onclick={() => {
        void toggleSearch();
      }}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="bar-icon"
          class={[TOOL, "aria-expanded:bg-hover"]}
        >
          <Search size={ICON_SIZE} aria-hidden="true" />
        </Button>
      {/snippet}
    </Tooltip>
    <DropdownMenu>
      <Tooltip label={sortLabel}>
        {#snippet child({ props: tip })}
          <DropdownMenuTrigger {...tip}>
            {#snippet child({ props })}
              <Button
                {...props}
                look="bar-icon"
                aria-label={sortLabel}
                aria-describedby={narrowedTo === undefined
                  ? undefined
                  : shownId}
                class={[TOOL, narrowedTo !== undefined && "bg-hover"]}
              >
                <ArrowDownUp size={ICON_SIZE} aria-hidden="true" />
              </Button>
            {/snippet}
          </DropdownMenuTrigger>
        {/snippet}
      </Tooltip>
      <DropdownMenuContent to="main" align="end" class="min-inline-book-menu">
        <DropdownMenuRadioGroup
          aria-label={m.library_sort()}
          value={direction}
          onValueChange={(chosen: string) => {
            if (isSortDirection(chosen)) {
              onChoose({ direction: chosen });
            }
          }}
        >
          {#each ORDERS as one (one.direction)}
            <DropdownMenuRadioItem value={one.direction}>
              {one.label()}
            </DropdownMenuRadioItem>
          {/each}
        </DropdownMenuRadioGroup>
        {#if shownInMenu !== undefined}
          <DropdownMenuSeparator />
          <DropdownMenuRadioGroup
            aria-label={m.series_show()}
            value={shownInMenu}
            onValueChange={(chosen: string) => {
              if (isBooksShown(chosen)) {
                onChoose({ shown: chosen });
              }
            }}
          >
            {#each SHOWN_OPTIONS as shown (shown)}
              <DropdownMenuRadioItem value={shown}>
                {SHOWN_LABELS[shown]()}
              </DropdownMenuRadioItem>
            {/each}
          </DropdownMenuRadioGroup>
        {/if}
      </DropdownMenuContent>
    </DropdownMenu>
    {#if narrowedTo !== undefined}
      <span id={shownId} hidden>
        {m.series_show_choice({ shown: SHOWN_LABELS[narrowedTo]() })}
      </span>
    {/if}
  </div>
  {#if isFieldShown}
    <InputGroup
      class={[
        "gap-sm rounded-shadcn-control border border-border bg-background ps-md pe-2xs text-muted block-touch-target focus-within:border-accent expanded:block-shadcn-button",
        LINUX_FIELD,
      ]}
    >
      <Search size={ICON_SIZE} aria-hidden="true" class="shrink-0" />
      <Input
        bind:ref={field}
        id={fieldId}
        type="search"
        aria-label={findLabel}
        placeholder={findLabel}
        value={search}
        class="no-search-cancel text-small text-foreground max-expanded:text-body"
        oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
          onSearch(event.currentTarget.value);
        }}
        onkeydown={(event: KeyboardEvent) => {
          if (event.key === "Escape") {
            event.preventDefault();
            void closeSearch();
          }
        }}
      />
      <Tooltip
        side="bottom"
        label={m.series_close_search()}
        type="button"
        aria-label={m.series_close_search()}
        onclick={() => {
          void closeSearch();
        }}
      >
        {#snippet child({ props })}
          <Button
            {...props}
            look="bar-icon"
            class="shrink-0 block-pointer-target inline-pointer-target"
          >
            <X size={ICON_SIZE} aria-hidden="true" />
          </Button>
        {/snippet}
      </Tooltip>
    </InputGroup>
  {/if}
</div>
