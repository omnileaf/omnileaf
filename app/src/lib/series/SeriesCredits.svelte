<script lang="ts">
  import type { SeriesCreator } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPhone, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { roleName } from "./creator-role.ts";
  import CreatorNames from "./CreatorNames.svelte";
  import { creditsOf } from "./credits.ts";

  const SLOT = "\u0000";
  const SEPARATOR = " ·";
  const BETWEEN_ROLES = " ";
  const PHONE_CREDIT =
    "android:max-medium:inline-flex android:max-medium:max-inline-full android:max-medium:items-baseline android:max-medium:gap-x-xs android:max-medium:align-top";
  const PHONE_CREDIT_WORDS =
    "android:max-medium:truncate android:max-medium:min-inline-none";

  let {
    creators,
    from,
    usesStandIns = false,
    onShowAll,
  }: {
    creators: readonly SeriesCreator[];
    from: string;
    usesStandIns?: boolean;
    onShowAll: () => void;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const credits = $derived(creditsOf(creators));
  const lines = $derived.by(() => {
    if (credits === undefined) {
      return [];
    }
    if (credits.kind === "by") {
      const [before = "", after = ""] = m
        .series_by({ names: SLOT })
        .split(SLOT);
      return [{ before, people: credits.creators, after }];
    }
    const last = credits.credits.length - 1;
    return credits.credits.map(({ role, creator }, index) => {
      const [before = "", after = ""] = m
        .series_credit({ role: roleName(role), name: SLOT })
        .split(SLOT);
      return {
        before,
        people: [creator],
        after: index === last ? after : `${after}${SEPARATOR}`,
      };
    });
  });
</script>

{#if credits !== undefined}
  <p
    class="text-native-series-meta/native-series-meta text-muted android:max-medium:self-stretch android:max-medium:text-native-row-subtitle android:max-medium:min-inline-none"
  >
    {#each lines as { before, people, after }, index (index)}
      {#if index > 0}{BETWEEN_ROLES}{/if}<span data-credit class={PHONE_CREDIT}>
        <span data-credit-words class={PHONE_CREDIT_WORDS}>
          {before}<CreatorNames
            creators={people}
            {from}
            {usesStandIns}
            isPlainOnPhone
          />{after}
        </span>
        {#if index === lines.length - 1 && credits.more > 0}
          {@render more(credits.more)}
        {/if}
      </span>
    {/each}
  </p>
{/if}

{#snippet more(count: number)}
  <button
    type="button"
    aria-label={m.series_show_all_creators({
      more: m.series_more_creators({ count }),
      count: creators.length,
    })}
    class={[
      "touch-target-around shrink-0 underline-offset-4 hover:underline focus-visible:underline",
      phoneOf(platform, width.current) === "android"
        ? "font-regular"
        : "font-medium",
      isPhone(platform, width.current)
        ? "text-native-on-button-plain"
        : "text-foreground",
    ]}
    onclick={onShowAll}
  >
    {m.series_more_creators({ count })}
  </button>
{/snippet}
