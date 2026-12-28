<script lang="ts">
  import { cn } from "#lib/components/cn.ts";
  import { Card } from "#lib/components/ui/card/index.ts";
  import { readingTime } from "#lib/history/reading-time.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { WINDOWS_CARD_PLATE } from "#lib/page/plates.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { ANDROID_FILLED_CARD } from "./up-next-look.ts";

  let {
    title,
    readSeconds,
    pageCount,
    secondsPerPage,
    isOnPhone,
  }: {
    title: string;
    readSeconds: number;
    pageCount: number;
    secondsPerPage: number;
    isOnPhone: boolean;
  } = $props();

  const isOnAndroidPhone = $derived(
    isOnPhone && currentPlatform() === "android",
  );
  const pages = $derived(new Intl.NumberFormat(getLocale()).format(pageCount));
  const time = $derived({
    value: readingTime(readSeconds),
    label: m.reader_stat_reading(),
  });
  const short = $derived([
    { value: pages, label: m.reader_stat_pages({ count: pageCount }) },
    {
      value: m.reader_stat_seconds({ seconds: secondsPerPage }),
      label: m.reader_stat_a_page(),
    },
  ]);
</script>

{#snippet figure({ value, label }: { value: string; label: string })}
  <div class={["flex flex-col", isOnAndroidPhone && "gap-xs"]}>
    <p
      class={[
        isOnPhone
          ? "text-native-end-stat/native-end-stat font-native-end-stat tracking-native-end-stat"
          : "text-title font-semibold",
        "tabular-nums",
      ]}
    >
      {value}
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
    <div class={isOnPhone ? "stats-short gap-lg" : undefined}>
      {#each short as stat (stat.label)}
        {@render figure(stat)}
      {/each}
    </div>
  </div>
</Card>
