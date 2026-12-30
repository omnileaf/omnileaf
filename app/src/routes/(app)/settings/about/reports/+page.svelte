<script lang="ts">
  import {
    IOS_ROW_TITLE_TYPE,
    IOS_ROW_SUBTITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { onMount } from "svelte";

  import { dateLocale } from "#lib/general/date-locale.ts";
  import { getTimeFormatSetting } from "#lib/general/time-format.svelte.ts";
  import { commands } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { PLATED_LIST } from "#lib/page/plates.ts";
  import { isPhone, isPointer } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    isAnswered,
    type KeptReport,
    yourReportsForDocument,
  } from "#lib/problem-report/your-reports.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { FLUSH_LIST, FLUSH_NOTE } from "#lib/settings/android-flush-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingsGround from "#lib/settings/SettingsGround.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const phone = new AndroidPhone();

  const yourReports = yourReportsForDocument();
  const timeFormat = getTimeFormatSetting();
  const width = new WindowWidth();

  onMount(() => {
    void hearReviews();
  });

  async function hearReviews(): Promise<void> {
    const keys = yourReports.sentKeys();
    if (keys.length === 0) {
      return;
    }
    const heard = await commands.problemReportStatuses(keys);
    if (heard.status === "ok") {
      yourReports.noteReviews(heard.data);
    }
  }

  function reportLine(report: KeptReport): string {
    if (report.lastReview?.kind === "duplicate") {
      return m.your_reports_already_reported({ code: report.code });
    }
    return isAnswered(report)
      ? m.your_reports_answered({ code: report.code })
      : m.your_reports_code({ code: report.code });
  }

  const intro = $derived.by(() => {
    const platform = data.appInfo.platform;
    if (isPointer(platform)) {
      return m.your_reports_intro_computer();
    }
    return isPhone(platform, width.current)
      ? m.your_reports_intro_phone()
      : m.your_reports_intro_tablet();
  });
  const madeAt = $derived(
    new Intl.DateTimeFormat(dateLocale(), {
      dateStyle: "long",
      timeStyle: "short",
      ...(timeFormat.hourCycle === undefined
        ? {}
        : { hourCycle: timeFormat.hourCycle }),
    }),
  );
</script>

<SettingsGround>
  <SectionHeading
    title={m.your_reports_title()}
    parent={{ route: "/(app)/settings/about", title: m.about_title() }}
  />
  <div
    class={[
      "mbs-pane-gap flex flex-col ios:max-medium:mbs-sm android:mbs-none",
      phone.isOn ? "gap-none" : "gap-sm ios-grouped:gap-xl",
    ]}
  >
    <p
      class={[
        phone.isOn ? FLUSH_NOTE : "text-detail text-muted",
        "ios-grouped:px-lg ios-grouped:text-footnote",
      ]}
    >
      {intro}
    </p>
    {#if yourReports.reports.length === 0}
      <p class="text-detail ios-grouped:px-lg">{m.your_reports_none()}</p>
    {:else}
      <ul
        aria-label={m.your_reports_title()}
        class={phone.isOn
          ? FLUSH_LIST
          : ["flex flex-col rounded-card", PLATED_LIST]}
      >
        {#each yourReports.reports as report (report.code)}
          <li
            class="flex flex-col gap-2xs px-lg py-md min-block-touch-target android:justify-center android:gap-none android:min-block-native-row-two ios-grouped:justify-center ios-grouped:gap-none ios-grouped:py-native-row-block ios-grouped:min-block-native-row-two"
          >
            <span
              class={[
                "font-medium expanded:font-semibold android:text-body android:font-regular android:tracking-native-row-title",
                IOS_ROW_TITLE_TYPE,
              ]}
            >
              {madeAt.format(report.madeAtMs)}
            </span>
            <span
              class={[
                "text-detail text-muted android:text-native-row-subtitle",
                IOS_ROW_SUBTITLE_TYPE,
              ]}
            >
              {reportLine(report)}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</SettingsGround>
