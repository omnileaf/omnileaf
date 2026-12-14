<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { BooksHeading } from "#lib/series/books-heading.ts";

  const ICON_BUTTON = "shrink-0 text-muted";

  let {
    id,
    fieldId,
    heading,
    isFinding,
    isSorting,
    onFind,
    onSortAndFilter,
    findButton = $bindable(null),
  }: {
    id: string;
    fieldId: string;
    heading: BooksHeading;
    isFinding: boolean;
    isSorting: boolean;
    onFind: () => void;
    onSortAndFilter: () => void;
    findButton?: HTMLButtonElement | null;
  } = $props();
</script>

<div class="flex items-center gap-sm min-block-native-target">
  <div class="flex flex-1 flex-wrap items-baseline gap-x-sm min-inline-none">
    <h2
      {id}
      tabindex="-1"
      class="text-native-books-heading/native-books-heading font-native-books-heading tracking-native-books-heading"
    >
      {heading.title}
    </h2>
    {#if heading.line !== ""}
      <p
        class="text-native-row-subtitle tracking-native-row-subtitle text-muted"
      >
        {heading.line}
      </p>
    {/if}
  </div>
  <Button
    bind:ref={findButton}
    type="button"
    variant="plain"
    iconOnly
    label={m.series_find_book()}
    aria-expanded={isFinding}
    aria-controls={isFinding ? fieldId : undefined}
    class={[
      ICON_BUTTON,
      "android:max-medium:aria-expanded:text-native-on-button-plain",
      "android-wallpaper:max-medium:aria-expanded:bg-native-button-secondary android-wallpaper:max-medium:aria-expanded:text-native-on-button-secondary",
    ]}
    onclick={onFind}
  >
    <Icon name="search" />
  </Button>
  <Button
    type="button"
    variant="plain"
    iconOnly
    label={m.library_filter_and_sort()}
    aria-haspopup="dialog"
    aria-expanded={isSorting}
    class={ICON_BUTTON}
    onclick={(event: MouseEvent & { currentTarget: HTMLButtonElement }) => {
      event.currentTarget.focus({ preventScroll: true });
      onSortAndFilter();
    }}
  >
    <Icon name="list-filter" />
  </Button>
</div>
