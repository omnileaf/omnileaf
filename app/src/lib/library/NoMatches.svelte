<script lang="ts">
  import { ListFilter, X } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { LibraryFilter } from "#lib/ipc/bindings.ts";
  import EmptyAction from "#lib/page/EmptyAction.svelte";
  import {
    ANDROID_PHONE_EMPTY,
    EMPTY_ACTION_GAP,
    WORDS_ALONE_ON_ITS_SIDE,
  } from "#lib/page/empty-action.ts";
  import EmptyState from "#lib/page/EmptyState.svelte";
  import { joinedList } from "#lib/language/joined-list.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import type { NameOf } from "#lib/screenshot-mode/stand-ins.ts";

  import { chipsOf } from "./active-filters";
  import { AndroidPhone } from "./android-phone.svelte";
  import { IosPhone } from "./ios-phone.svelte.ts";
  import {
    ADULT_LISTED,
    type AdultSeen,
    type TagAliases,
  } from "./library-listing";

  const ANDROID_CLEAR = `${EMPTY_ACTION_GAP} native-target flex items-center justify-center gap-sm rounded-full border-0 inset-ring inset-ring-native-button-outline-edge bg-transparent px-lg text-native-button/native-button font-native-button tracking-native-button text-muted block-native-button`;
  const ANDROID_CLEAR_ICON_SIZE = 20;

  let {
    filter,
    tagName,
    tagAliases,
    adultSeen = ADULT_LISTED,
    onClear,
  }: {
    filter: LibraryFilter;
    tagName: NameOf;
    tagAliases?: TagAliases;
    adultSeen?: AdultSeen;
    onClear: () => void;
  } = $props();

  const IPHONE_CLEAR_ICON_SIZE = 16;
  const android = new AndroidPhone();
  const ios = new IosPhone();
  const labels = $derived(
    chipsOf(filter, tagName, tagAliases, adultSeen).map(({ label }) => label),
  );
  const body = $derived.by(() => {
    const [only] = labels;
    if (labels.length === 0 || only === undefined) {
      return m.library_no_matches_unchanged();
    }
    if (labels.length === 1) {
      return m.library_no_matches_one({ filter: only });
    }
    return m.library_no_matches_many({ filters: joinedList(labels) });
  });
</script>

<EmptyState
  icon={ListFilter}
  iosIcon="list-filter"
  title={m.library_no_matches_title()}
  {body}
  class={android.isOn ? ANDROID_PHONE_EMPTY : WORDS_ALONE_ON_ITS_SIDE}
>
  {#if currentPlatform() === "android"}
    <Button
      type="button"
      look="outline"
      class={ANDROID_CLEAR}
      onclick={onClear}
    >
      <Icon name="x" size={ANDROID_CLEAR_ICON_SIZE} />
      {m.library_clear_all_filters()}
    </Button>
  {:else if ios.isOn}
    <Button
      type="button"
      variant="secondary"
      class={EMPTY_ACTION_GAP}
      onclick={onClear}
    >
      <Icon name="x" size={IPHONE_CLEAR_ICON_SIZE} />
      {m.library_clear_all_filters()}
    </Button>
  {:else}
    <EmptyAction
      icon={X}
      label={m.library_clear_all_filters()}
      rank="other"
      onclick={onClear}
    />
  {/if}
</EmptyState>
