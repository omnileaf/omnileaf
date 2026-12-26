<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";
  import { onMount, untrack } from "svelte";

  import {
    afterNavigate,
    beforeNavigate,
    type NavigationType,
  } from "$app/navigation";
  import { resolve } from "$app/paths";
  import { events, type Platform } from "#lib/ipc/bindings.ts";
  import { countCommandsIn } from "#lib/ipc/ipc-activity.ts";
  import { navigateByItself, tapBehind } from "#lib/navigation/navigate-to.ts";
  import { ownExcursions } from "#lib/page/own-excursions.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import { captureEnvironment } from "./capture-environment.ts";
  import {
    type ArrivedBy,
    type CaptureRefusal,
    reportCaptureForDocument,
  } from "./report-capture.svelte.ts";
  import ReportCaptureControl from "./ReportCaptureControl.svelte";
  import ReportCaptureFrame from "./ReportCaptureFrame.svelte";

  const FORGOTTEN = "omnileaf-report-screenshots-forgotten";
  const REFUSALS: Record<CaptureRefusal, () => string> = {
    report: m.report_capture_started,
    editing: m.report_capture_editing,
    overlay: m.report_capture_overlay,
    changing: m.report_capture_changing,
    unavailable: m.report_capture_unavailable,
    failed: m.report_screenshot_failed,
    unnumbered: m.report_capture_unnumbered,
  };

  let { platform }: { platform: Platform } = $props();

  const capture = reportCaptureForDocument();
  const notices = getNotices();

  if (untrack(() => platform) === "android") {
    capture.useEnvironment(
      captureEnvironment({
        mode: getScreenshotMode(),
        commands: countCommandsIn(window),
        listenForLibraryChanges: (heard) =>
          events.libraryChanged.listen(() => {
            heard();
          }),
        goTo: (path) => navigateByItself(path),
        isOwnScreenOpen: () => ownExcursions.isOpen,
        goToReport: async () => {
          await navigateByItself(resolve("/(app)/settings/about"), {
            replace: true,
          });
          await navigateByItself(resolve("/(app)/settings/about/report"));
        },
        sayRefused: (refusal) => {
          notices.show({
            tone: "warning",
            icon: CircleAlert,
            title: REFUSALS[refusal](),
            mayLapse: true,
          });
        },
      }),
    );
  }

  function arrivalOf(type: NavigationType, isMovedByApp: boolean): ArrivedBy {
    if (isMovedByApp) {
      return "app";
    }
    return type === "popstate" ? "back" : "move";
  }

  afterNavigate(({ to, type }) => {
    if (to !== null) {
      capture.followNavigation(
        `${to.url.pathname}${to.url.search}`,
        arrivalOf(type, capture.isHistoryMovedByApp),
      );
    }
  });

  beforeNavigate((navigation) => {
    const tap = tapBehind(navigation);
    if (tap !== undefined) {
      capture.leavingBy(tap);
    }
    if (
      navigation.type === "popstate" &&
      !capture.isHistoryMovedByApp &&
      (capture.isOnFirstScreen || capture.phase === "capturing")
    ) {
      navigation.cancel();
      void capture.cancel();
    }
  });

  onMount(() => {
    const forget = (): void => {
      capture.picturesForgotten();
    };
    addEventListener(FORGOTTEN, forget);
    return () => {
      removeEventListener(FORGOTTEN, forget);
    };
  });
</script>

<svelte:document
  onclickcapture={(event: MouseEvent) => {
    capture.tapped(event);
  }}
  onvisibilitychange={() => {
    if (document.hidden) {
      void capture.leaveForBackground(ownExcursions.isOpen);
    }
  }}
/>

<ReportCaptureControl {capture} />
{#if capture.screenshot.capturing !== undefined}
  <ReportCaptureFrame
    id={capture.screenshot.capturing}
    oncancel={() => {
      void capture.cancel();
    }}
  />
{/if}
