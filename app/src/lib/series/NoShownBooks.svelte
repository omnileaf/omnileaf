<script lang="ts">
  import { List, X } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import type { ButtonVariant } from "#lib/components/ui/button/looks.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import { ROW_TITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import type { BookSection, BooksShown } from "#lib/ipc/bindings.ts";
  import { currentPlatform, type PhonePlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { SERIES_CONTROL } from "./series-control.ts";

  interface PhoneAction {
    readonly words: string;
    readonly variant: ButtonVariant;
    readonly hasIcon: boolean;
    readonly iconSize: number;
    readonly box: string;
  }

  const ICON_SIZE = 18;
  const PHONE_ACTIONS: Readonly<Record<PhonePlatform, PhoneAction>> = {
    ios: {
      words: "text-body",
      variant: "plain",
      hasIcon: false,
      iconSize: ICON_SIZE,
      box: "",
    },
    android: {
      words: ROW_TITLE_TYPE,
      variant: "secondary",
      hasIcon: true,
      iconSize: 20,
      box: "border-none grouped:bg-android-container-highest",
    },
  };
  const TAB_NO_MATCH = {
    volumes: m.series_no_volume_match,
    chapters: m.series_no_chapter_match,
    specials: m.series_no_special_match,
  } satisfies Record<BookSection, (inputs: { search: string }) => string>;

  let {
    phone: phonePlatform,
    search,
    shown,
    tab,
    onClearSearch,
    onShowAll,
  }: {
    phone: PhonePlatform | undefined;
    search: string;
    shown: BooksShown;
    tab?: BookSection | undefined;
    onClearSearch: () => void;
    onShowAll: () => void;
  } = $props();

  const drawnAs = $derived(
    currentPlatform() === "android" ? "android" : phonePlatform,
  );
  const phone = $derived(
    drawnAs === undefined ? undefined : PHONE_ACTIONS[drawnAs],
  );
  const action = $derived(
    phone === undefined
      ? { look: "outline" as const, class: SERIES_CONTROL }
      : { variant: phone.variant },
  );
  const hasIcon = $derived(phone?.hasIcon !== false);
  const words = $derived(phone?.words ?? "text-body linux:text-small");
  const searched = $derived(search.trim());
  const iconSize = $derived(phone?.iconSize ?? ICON_SIZE);
  const noMatch = $derived(
    (tab === undefined ? m.series_no_match : TAB_NO_MATCH[tab])({
      search: searched,
    }),
  );
</script>

<Card
  class={[
    "flex flex-col items-center gap-md px-lg py-xl text-center expanded:p-2xl",
    phone === undefined && "shadow-card-rest",
    phone?.box,
  ]}
>
  {#if searched !== ""}
    <p class={words}>{noMatch}</p>
    <Button type="button" {...action} onclick={onClearSearch}>
      {#if hasIcon}
        <X size={iconSize} aria-hidden="true" />
      {/if}
      {m.series_clear_search()}
    </Button>
  {:else}
    <p class={words}>
      {shown === "bookmarked" ? m.series_no_bookmarked() : m.series_no_unread()}
    </p>
    <Button type="button" {...action} onclick={onShowAll}>
      {#if hasIcon}
        <List size={iconSize} aria-hidden="true" />
      {/if}
      {m.series_show_all_books()}
    </Button>
  {/if}
</Card>
