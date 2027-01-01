<script lang="ts">
  import { Search, X } from "@lucide/svelte";
  import type { ClassValue } from "svelte/elements";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { LINUX_FIELD } from "#lib/components/ui/input/linux-field.ts";
  import { InputGroup } from "#lib/components/ui/input-group/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { type Platform, SEARCH_MAX_CHARS } from "#lib/ipc/bindings.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { searchShortcutLabel } from "#lib/search/quick-open-shortcut.ts";
  import { ANDROID_SEARCH_VIEW, IOS_SEARCH } from "#lib/search/search-look.ts";

  const ICON_SIZE = 16;
  const CLEAR_ICON_SIZE = 14;
  const ANDROID_CLEAR_ICON_SIZE = 24;

  let {
    field = $bindable(null),
    text,
    platform,
    look,
    class: className,
    onFind,
  }: {
    field?: HTMLInputElement | null;
    text: string;
    platform: Platform;
    look: "bar" | "field";
    class?: ClassValue;
    onFind: (text: string) => void;
  } = $props();

  const android = new AndroidPhone();
  const ios = new IosPhone();
  const isAndroidBar = $derived(android.isOn && look === "bar");
  const isIosBar = $derived(ios.isOn && look === "bar");
</script>

<InputGroup
  as={look === "field" ? "label" : "div"}
  class={[
    isAndroidBar
      ? ANDROID_SEARCH_VIEW.field
      : [
          "gap-sm px-md text-muted",
          look === "bar"
            ? "rounded-search-field bg-well block-touch-target"
            : `rounded-control border border-field bg-card block-pointer-button focus-within:border-accent ${LINUX_FIELD}`,
          isIosBar && ["text-foreground", IOS_SEARCH.field],
        ],
    className,
  ]}
>
  {#if platform === "android" && !isAndroidBar}
    <Icon name="search" size={ICON_SIZE} class="shrink-0" />
  {:else if platform !== "android"}
    <Search
      size={ICON_SIZE}
      aria-hidden="true"
      class={["shrink-0", isIosBar && IOS_SEARCH.icon]}
    />
  {/if}
  <Input
    bind:ref={field}
    type="search"
    value={text}
    aria-label={m.history_search()}
    placeholder={m.history_search()}
    maxlength={SEARCH_MAX_CHARS}
    class={[
      "no-search-cancel text-foreground",
      look === "bar" ? "text-body" : "text-small",
      isIosBar && IOS_SEARCH.input,
    ]}
    oninput={(event: Event & { currentTarget: HTMLInputElement }) => {
      onFind(event.currentTarget.value);
    }}
  />
  {#if look === "bar" && text !== ""}
    <Tooltip
      label={m.search_clear()}
      type="button"
      aria-label={m.search_clear()}
      onclick={() => {
        onFind("");
        field?.focus();
      }}
    >
      {#snippet child({ props })}
        <Button
          {...props}
          look="icon"
          class={isAndroidBar
            ? ANDROID_SEARCH_VIEW.clearAtEdge
            : "shrink-0 bg-chip text-muted block-search-clear inline-search-clear ios:max-medium:relative ios:max-medium:before:absolute ios:max-medium:before:block-touch-target ios:max-medium:before:inline-touch-target"}
        >
          {#if isAndroidBar}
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
  {#if look === "field"}
    <Kbd aria-hidden="true">{searchShortcutLabel(platform)}</Kbd>
  {/if}
</InputGroup>
