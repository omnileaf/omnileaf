<script lang="ts">
  import type { Snippet } from "svelte";

  import { Info, ScrollText } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import type { ProblemReportPreview } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";

  import IncludedRow from "./IncludedRow.svelte";
  import { CurrentReportRowsLook, REPORT_LISTS } from "./report-rows-look.ts";

  let {
    report,
    screenshot,
  }: {
    report: ProblemReportPreview;
    screenshot?: Snippet;
  } = $props();

  const logId = $props.id();
  const rowsLook = new CurrentReportRowsLook();
  const android = androidListLook();
  const isIos = currentPlatform() === "ios";
  let isLogShown = $state(false);

  const versionOnDevice = $derived(
    report.device === null
      ? report.version
      : m.about_version_details_on_device({
          details: report.version,
          device: report.device,
        }),
  );
  const version = $derived(
    report.system === null
      ? versionOnDevice
      : m.report_version_on_system({
          version: versionOnDevice,
          system: report.system,
        }),
  );
  const logHint = $derived(
    report.log.length === 0
      ? m.report_log_empty()
      : m.report_log_hint({ count: report.log.length }),
  );
</script>

<section data-settings-group aria-label={m.report_included()}>
  <ul class={REPORT_LISTS[rowsLook.current]}>
    <IncludedRow
      icon={Info}
      iconName="info"
      label={m.report_version_and_device()}
      hint={version}
    />
    <IncludedRow
      icon={ScrollText}
      iconName="scroll-text"
      label={m.report_log()}
      hint={logHint}
    >
      {#snippet action()}
        {#if report.log.length > 0 && (android.isOn || isIos)}
          <Button
            variant="plain"
            aria-expanded={isLogShown}
            aria-controls={logId}
            class={[
              "shrink-0",
              isIos && "native-target ms-auto -me-native-button-inline",
            ]}
            onclick={() => {
              isLogShown = !isLogShown;
            }}
          >
            {isLogShown ? m.report_log_hide() : m.report_log_show()}
          </Button>
        {:else if report.log.length > 0}
          <Button
            look="bar-icon"
            aria-expanded={isLogShown}
            aria-controls={logId}
            class="-me-sm shrink-0 px-md font-medium min-block-touch-target desktop:px-sm desktop:text-small desktop:min-block-pointer-target"
            onclick={() => {
              isLogShown = !isLogShown;
            }}
          >
            {isLogShown ? m.report_log_hide() : m.report_log_show()}
          </Button>
        {/if}
      {/snippet}
      {#if isLogShown}
        <pre
          id={logId}
          role="region"
          aria-label={m.report_log()}
          class="mx-lg mbe-md rounded-card bg-well px-list-row py-md font-mono text-code wrap-anywhere whitespace-pre-wrap select-text">{report.log.join(
            "\n",
          )}</pre>
      {/if}
    </IncludedRow>
    {@render screenshot?.()}
  </ul>
</section>
