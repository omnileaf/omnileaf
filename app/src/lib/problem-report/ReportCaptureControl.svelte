<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { ReportCapture } from "./report-capture.svelte.ts";

  let { capture }: { capture: ReportCapture } = $props();

  const hintId = $props.id();
  const BAR = "--report-capture-bar";
  let captureButton = $state<HTMLElement | null>(null);
  let barHeight = $state(0);

  /** While a screen is being chosen the bar keeps its strip, so nothing a person taps sits under it; while the picture is taken the strip goes, so the picture shows the screen as it is. */
  $effect(() => {
    const root = document.documentElement;
    if (
      (capture.phase === "leaving" || capture.phase === "choosing") &&
      barHeight > 0
    ) {
      root.style.setProperty(BAR, `${String(barHeight)}px`);
    } else {
      root.style.removeProperty(BAR);
    }
    return () => {
      root.style.removeProperty(BAR);
    };
  });

  /** Capture takes focus once capturing has landed on its first screen, when it can first be pressed. */
  $effect(() => {
    if (
      capture.phase === "choosing" &&
      capture.needsFocus &&
      captureButton !== null
    ) {
      capture.needsFocus = false;
      captureButton.focus();
    }
  });
</script>

{#if capture.isActive}
  <section
    data-report-capture-hidden
    data-keeps-overlays-open
    aria-label={m.report_capture_controls()}
    aria-busy={capture.phase === "leaving" || undefined}
    bind:offsetHeight={barHeight}
    class="pointer-events-auto fixed inset-x-none inset-be-system-bottom z-notice flex flex-wrap items-center justify-end gap-sm bg-native-tab-bar px-page-end py-xs"
  >
    <p id={hintId} class="sr-only">{m.report_capture_started()}</p>
    <Button variant="plain" onclick={() => void capture.cancel()}>
      {m.report_screenshot_cancel()}
    </Button>
    <Button
      bind:ref={captureButton}
      aria-describedby={hintId}
      aria-disabled={!capture.canTake || undefined}
      class="aria-disabled:bg-native-control-disabled aria-disabled:text-native-on-control-disabled"
      disabled={capture.phase === "capturing"}
      onclick={() => void capture.take()}
    >
      {m.report_capture()}
    </Button>
  </section>
{/if}
