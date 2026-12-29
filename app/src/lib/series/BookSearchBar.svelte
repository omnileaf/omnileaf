<script lang="ts">
  import { MediaQuery } from "svelte/reactivity";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { closesOnBack } from "#lib/navigation/overlay-back.ts";
  import { ANDROID_TABLET_QUERY, WindowWidth } from "#lib/page/breakpoints.ts";
  import { whenKeyboardOpens } from "#lib/page/keyboard-inset.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { ANDROID_SEARCH_VIEW } from "#lib/search/search-look.ts";

  let {
    field = $bindable(null),
    id,
    search,
    onSearch,
    onClose,
  }: {
    field?: HTMLInputElement | null;
    id: string;
    search: string;
    onSearch: (search: string) => void;
    onClose: () => void;
  } = $props();

  const width = new WindowWidth();
  const isTablet = new MediaQuery(ANDROID_TABLET_QUERY);
  const isPhoneOrTablet = $derived(
    phoneOf(currentPlatform(), width.current) === "android" ||
      (currentPlatform() === "android" && isTablet.current),
  );
  let bar = $state<HTMLDivElement | null>(null);

  $effect(() => {
    const shown = bar;
    if (shown === null || !isPhoneOrTablet) {
      return undefined;
    }
    return whenKeyboardOpens(document.documentElement, () => {
      if (shown.contains(document.activeElement)) {
        shown.scrollIntoView({ block: "start" });
      }
    });
  });

  function closeOnEscape(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  }
</script>

<InputGroup
  bind:ref={bar}
  class={[
    "flex-1 gap-lg rounded-full bg-native-search-view ps-lg pe-xs text-foreground block-native-button-large min-inline-none focus-within:focus-ring",
    isPhoneOrTablet && "scroll-mbs-below-pinned-bar",
  ]}
>
  <Icon name="search" class="shrink-0" />
  <Input
    bind:ref={field}
    {@attach closesOnBack}
    {id}
    type="search"
    aria-label={m.series_find_book()}
    placeholder={m.series_find_book()}
    value={search}
    class={[
      "no-search-cancel text-native-search-field/native-search-field font-native-search-field text-foreground",
      isPhoneOrTablet
        ? "tracking-native-row-title"
        : "tracking-native-search-field",
    ]}
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      onSearch(event.currentTarget.value);
    }}
    onkeydown={closeOnEscape}
  />
  <Tooltip
    label={m.series_close_search()}
    type="button"
    aria-label={m.series_close_search()}
    onclick={onClose}
  >
    {#snippet child({ props })}
      <Button {...props} look="icon" class={ANDROID_SEARCH_VIEW.clear}>
        <Icon name="x" />
      </Button>
    {/snippet}
  </Tooltip>
</InputGroup>
