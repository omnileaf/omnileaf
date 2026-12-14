<script lang="ts">
  import { leavingTheApp } from "#lib/page/own-excursions.ts";
  import { CircleAlert } from "@lucide/svelte";
  import { onDestroy } from "svelte";

  import { invalidate } from "$app/navigation";
  import {
    Alert,
    AlertActions,
    AlertButton,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import { commands } from "#lib/ipc/bindings.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import IncludedRows from "#lib/problem-report/IncludedRows.svelte";
  import ReportCaptureFrame from "#lib/problem-report/ReportCaptureFrame.svelte";
  import ReportScreenshotRow from "#lib/problem-report/ReportScreenshotRow.svelte";
  import { ReportScreenshot } from "#lib/problem-report/report-screenshot.svelte.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { PROBLEM_REPORT } from "#lib/problem-report/problem-report.ts";
  import { localDayOf } from "#lib/history/local-date.ts";
  import { appleDeviceOf } from "#lib/library/folder-location.ts";
  import { showFileLabel, showFolderLabel } from "#lib/page/show-file.ts";
  import {
    ReportSharing,
    type Shared,
  } from "#lib/problem-report/report-sharing.svelte.ts";
  import SendToOmnileaf from "#lib/problem-report/SendToOmnileaf.svelte";
  import { sharedNotice } from "#lib/problem-report/shared-notice.ts";
  import WaysToSend from "#lib/problem-report/WaysToSend.svelte";
  import { yourReportsForDocument } from "#lib/problem-report/your-reports.svelte.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { FLUSH_NOTE } from "#lib/settings/android-flush-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const phone = new AndroidPhone();

  const notices = getNotices();
  const yourReports = yourReportsForDocument();
  const platform = $derived(data.appInfo.platform);
  const reportScreenshot = new ReportScreenshot(commands, getScreenshotMode());

  onDestroy(() => {
    reportScreenshot.clear();
  });

  function followVisibility(): void {
    if (document.hidden) {
      reportScreenshot.clear();
    }
  }

  async function showSaved(): Promise<void> {
    const shown = await leavingTheApp(commands.showSavedProblemReport)();
    if (shown.status === "error") {
      notices.show({
        tone: "warning",
        icon: CircleAlert,
        title: m.report_folder_unavailable(),
        mayLapse: true,
      });
    }
  }

  async function copyCode(code: string): Promise<void> {
    const copied = await commands.copyProblemReportCode(code);
    if (copied.status === "error") {
      notices.show({
        tone: "warning",
        icon: CircleAlert,
        title: m.report_code_copy_failed(),
        mayLapse: true,
      });
    }
  }

  const sharing = new ReportSharing(
    commands,
    () => localDayOf(new Date()),
    (shared: Shared) => {
      if (data.report.status !== "ok") {
        return;
      }
      const { code } = data.report.data;
      yourReports.keep({
        code,
        madeAtMs: Date.now(),
        way: shared.way,
        ...(shared.way === "send" ? { statusKey: shared.sent.statusKey } : {}),
      });
      const notice = sharedNotice(shared, {
        code,
        platform,
        appleDevice: appleDeviceOf(navigator.userAgent),
        isAndroidPhone: phone.isOn,
        showFolder: {
          label:
            platform === "android"
              ? showFolderLabel(platform)
              : showFileLabel(platform),
          run: () => {
            void showSaved();
          },
        },
        copyCode: {
          label: m.report_copy_code(),
          run: () => {
            void copyCode(code);
          },
        },
      });
      if (notice !== undefined) {
        notices.show(notice);
      }
    },
    () => reportScreenshot.attachmentId,
  );
</script>

<svelte:document onvisibilitychange={followVisibility} />

<div class="contents" data-report-capture-safe>
  <SectionHeading
    title={m.about_report_problem()}
    parent={{ route: "/(app)/settings/about", title: m.about_title() }}
  />
</div>
<div
  class={[
    "mbs-pane-gap flex flex-col android:mbs-none",
    phone.isOn ? "gap-none" : "gap-sm",
  ]}
>
  <p
    data-report-capture-safe
    class={phone.isOn ? FLUSH_NOTE : "text-detail text-muted"}
  >
    {m.report_intro()}
  </p>
  {#if data.report.status === "ok"}
    <IncludedRows report={data.report.data}>
      {#snippet screenshot()}
        {#if platform === "android"}
          <ReportScreenshotRow screenshot={reportScreenshot} />
        {/if}
      {/snippet}
    </IncludedRows>
    {#if reportScreenshot.capturing !== undefined}
      <ReportCaptureFrame
        id={reportScreenshot.capturing}
        oncancel={() => {
          reportScreenshot.clear();
        }}
      />
    {/if}
    <SendToOmnileaf {sharing} />
    <WaysToSend {sharing} canSave />
  {:else}
    <Alert
      tone="warning"
      icon={CircleAlert}
      iconName="circle-alert"
      role="alert"
    >
      <AlertTitle>{m.report_failed()}</AlertTitle>
      <AlertActions>
        <AlertButton
          emphasis="quiet"
          onclick={() => {
            void invalidate(PROBLEM_REPORT);
          }}
        >
          {m.report_try_again()}
        </AlertButton>
      </AlertActions>
    </Alert>
  {/if}
</div>
