<script lang="ts">
  import { X } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { isComposing } from "#lib/search/composition.ts";

  const SEARCH_ICON_SIZE = 17;
  const CLOSE_ICON_SIZE = 14;

  let {
    id,
    search,
    onSearch,
    onClose,
    field = $bindable(null),
  }: {
    id: string;
    search: string;
    onSearch: (search: string) => void;
    onClose: () => void;
    field?: HTMLInputElement | null;
  } = $props();

  function closeFromKeyboard(event: KeyboardEvent): void {
    if (isComposing(event)) {
      return;
    }
    if (event.key === "Escape" || (event.key === "Enter" && search === "")) {
      event.preventDefault();
      onClose();
    }
  }
</script>

<InputGroup
  class="gap-native-search-field-gap rounded-full bg-native-button-secondary ps-md pe-sm text-muted min-block-touch-target focus-within:focus-ring"
>
  <Icon name="search" size={SEARCH_ICON_SIZE} class="shrink-0" />
  <Input
    bind:ref={field}
    {id}
    type="search"
    aria-label={m.series_find_book()}
    placeholder={m.series_find_book()}
    value={search}
    class="no-search-cancel self-stretch text-native-row-title/native-row-title tracking-native-row-title text-foreground"
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      onSearch(event.currentTarget.value);
    }}
    onkeydown={closeFromKeyboard}
  />
  <Button
    type="button"
    look="icon"
    aria-label={m.series_close_search()}
    class="relative shrink-0 bg-chip text-muted block-search-clear inline-search-clear before:absolute before:block-touch-target before:inline-touch-target"
    onclick={onClose}
  >
    <X size={CLOSE_ICON_SIZE} strokeWidth={2.5} aria-hidden="true" />
  </Button>
</InputGroup>
