<script lang="ts">
  import { Search } from "@lucide/svelte";
  import { untrack } from "svelte";

  import { afterNavigate, goto, onNavigate } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { navigating } from "$app/state";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { type Platform, SEARCH_MAX_CHARS } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { isPhone, phoneOf } from "#lib/page/platform.ts";
  import { NATIVE_TOP_BAR } from "#lib/page/top-bar.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { shortcut } from "#lib/shortcut.ts";

  import { searchShortcutLabel } from "./quick-open-shortcut.ts";
  import { SEARCH_ROUTE_ID, searchQuery } from "./search-route";
  import { searchOpening } from "./search-opening.ts";

  const ICON_SIZE = 16;
  const IOS_BAR_ICON_SIZE = 22;
  const FIELD_ICON_SIZE = 16;
  const FIELD_LOOKS = {
    today: {
      group:
        "gap-sm border border-input-group-edge bg-input-group px-md text-muted block-shadcn-control",
      words: "text-small",
    },
    android: {
      group:
        "gap-md my-xs rounded-full border-0 bg-android-container-high px-md text-muted shadow-none block-native-button",
      words: "text-native-row-title/native-row-title tracking-native-row-title",
    },
  };

  let { platform }: { platform: Platform } = $props();

  const width = new WindowWidth();
  const ios = new IosPhone();
  const phone = $derived(phoneOf(platform, width.current));
  const isAndroid = $derived(platform === "android");
  const field = $derived(isAndroid ? FIELD_LOOKS.android : FIELD_LOOKS.today);
  const label = $derived(
    phone === "android" ? m.search_open_library() : m.search_open(),
  );

  let entry: HTMLAnchorElement | undefined = $state();

  /** The button that opened Search takes the focus back once Search is left. */
  let takesFocusBack = $state(
    untrack(
      () =>
        phone === "android" && navigating.from?.route.id === SEARCH_ROUTE_ID,
    ),
  );

  const isFocusedQuietly = $derived(
    takesFocusBack && !searchOpening.wasLeftByKey,
  );

  afterNavigate(() => {
    takesFocusBack = false;
  });

  onNavigate(({ to, complete }) => {
    if (
      phone === "android" &&
      entry !== undefined &&
      to?.route.id === SEARCH_ROUTE_ID
    ) {
      searchOpening.begin(entry, complete);
    }
  });

  function searchTheLibrary(): void {
    void goto(resolve(SEARCH_ROUTE_ID));
  }

  function openSearch(
    event: Event & { currentTarget: HTMLInputElement },
  ): void {
    void goto(
      resolve(`/(app)/search${searchQuery(event.currentTarget.value)}`),
    );
  }
</script>

<svelte:window
  {@attach shortcut({
    key: "f",
    command: platform,
    shift: false,
    inTextFields: true,
    run: searchTheLibrary,
  })}
/>

<Tooltip label={isFocusedQuietly ? undefined : label}>
  {#snippet child({ props })}
    <a
      {...props}
      bind:this={entry}
      href={resolve(SEARCH_ROUTE_ID)}
      aria-label={label}
      data-arrival-focus={takesFocusBack
        ? isFocusedQuietly
          ? "quiet"
          : ""
        : undefined}
      class={[
        "flex items-center justify-center rounded-full transition-control hover:tint-hover active:tint-pressed search-field:hidden",
        isAndroid || isPhone(platform, width.current)
          ? NATIVE_TOP_BAR.barButton
          : "block-touch-target inline-touch-target",
      ]}
    >
      {#if isAndroid}
        <Icon name="search" />
      {:else}
        <Search
          size={ios.isOn ? IOS_BAR_ICON_SIZE : ICON_SIZE}
          aria-hidden="true"
        />
      {/if}
    </a>
  {/snippet}
</Tooltip>
<InputGroup
  as="label"
  class={[
    "hidden rounded-input-group inline-library-search focus-within:border-accent macos:shadow-raised windows:border-be-windows-stroke-strong linux:shadow-raised in-toolbar:inline-library-search-toolbar search-field:flex",
    field.group,
  ]}
>
  {#if isAndroid}
    <Icon name="search" class="shrink-0 text-foreground" />
  {:else}
    <Search size={FIELD_ICON_SIZE} aria-hidden="true" class="shrink-0" />
  {/if}
  <Input
    type="search"
    aria-label={m.search_field()}
    placeholder={m.search_field()}
    maxlength={SEARCH_MAX_CHARS}
    class={["no-search-cancel text-foreground", field.words]}
    oninput={openSearch}
  />
  {#if !isAndroid}
    <Kbd aria-hidden="true">{searchShortcutLabel(platform)}</Kbd>
  {/if}
</InputGroup>
