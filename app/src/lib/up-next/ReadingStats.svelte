<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import { readingTime } from "#lib/history/reading-time.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { WINDOWS_CARD_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { ANDROID_FILLED_CARD } from "./up-next-look.ts";

  type Counted = (amount: number) => number;

  /** What a time counts up from, since "under 1 min" can take a line more than the time it grows into. */
  const A_MINUTE = 60;

  let {
    title,
    readSeconds,
    pageCount,
    secondsPerPage,
    isOnPhone,
    counted = 1,
  }: {
    title: string;
    readSeconds: number;
    pageCount: number;
    secondsPerPage: number;
    isOnPhone: boolean;
    /** How much of each figure is shown while they count up, which only an eye sees: the whole figure is always there to be read out. */
    counted?: number;
  } = $props();

  const isOnAndroidPhone = $derived(
    isOnPhone && currentPlatform() === "android",
  );
  const inFull = (amount: number) => amount;
  const soFar = (amount: number) => Math.round(amount * counted);
  const pages = $derived(new Intl.NumberFormat(getLocale()));
  const time = $derived({
    value: (shown: Counted) =>
      readingTime(
        Math.max(shown(readSeconds), Math.min(readSeconds, A_MINUTE)),
      ),
    label: m.reader_stat_reading(),
  });
  const short = $derived([
    {
      value: (shown: Counted) => pages.format(shown(pageCount)),
      label: m.reader_stat_pages({ count: pageCount }),
    },
    {
      value: (shown: Counted) =>
        m.reader_stat_seconds({ seconds: shown(secondsPerPage) }),
      label: m.reader_stat_a_page(),
    },
  ]);
</script>

{#snippet figure({
  value,
  label,
}: {
  value: (shown: Counted) => string;
  label: string;
})}
  <div class={["flex flex-col", isOnAndroidPhone && "gap-xs"]}>
    <p
      class={[
        isOnPhone
          ? "text-native-end-stat/native-end-stat font-native-end-stat tracking-native-end-stat"
          : "text-title font-semibold",
        "relative tabular-nums",
      ]}
    >
      {#if counted < 1}
        <span class="opacity-0">{value(inFull)}</span>
        <span
          aria-hidden="true"
          data-counted-so-far
          class="absolute inset-s-none inset-bs-none wrap-anywhere"
        >
          {value(soFar)}
        </span>
      {:else}
        {value(inFull)}
      {/if}
    </p>
    <p
      class={[
        isOnPhone
          ? "text-native-end-stat-label/native-end-stat-label font-native-end-stat-label tracking-native-end-stat-label"
          : "text-caption",
        "text-muted",
      ]}
    >
      {label}
    </p>
  </div>
{/snippet}

<Card
  role="group"
  aria-label={m.reader_stats_label({ title })}
  class={cn(
    isOnAndroidPhone
      ? ["@container px-series-card py-lg", ANDROID_FILLED_CARD]
      : isOnPhone
        ? "@container p-lg"
        : "@container p-lg expanded:px-xl",
    WINDOWS_CARD_PLATE,
  )}
>
  <div class={isOnPhone ? "stats-row" : "stats-thirds"}>
    {@render figure(time)}
    <div class={isOnPhone ? "stats-short gap-lg" : "stats-two-thirds"}>
      {#each short as stat (stat.label)}
        {@render figure(stat)}
      {/each}
    </div>
  </div>
</Card>
