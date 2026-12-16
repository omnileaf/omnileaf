<script lang="ts">
  import { afterNavigate } from "$app/navigation";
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
    if (capture.phase === "choosing" && barHeight > 0) {
      root.style.setProperty(BAR, `${String(barHeight)}px`);
    } else {
      root.style.removeProperty(BAR);
    }
    return () => {
      root.style.removeProperty(BAR);
    };
  });

  afterNavigate(() => {
    if (capture.phase === "choosing" && capture.needsFocus) {
      capture.needsFocus = false;
      captureButton?.focus();
    }
  });
</script>

{#if capture.isActive}
  <section
    data-report-capture-hidden
    data-keeps-overlays-open
    aria-label={m.report_capture_controls()}
    bind:offsetHeight={barHeight}
    class="pointer-events-auto fixed inset-x-none inset-be-system-bottom z-notice flex flex-wrap items-center justify-end gap-sm bg-android-container-high px-page-end py-xs shadow-floating"
  >
    <p id={hintId} class="sr-only">{m.report_capture_started()}</p>
    <Button variant="plain" onclick={() => void capture.cancel()}>
      {m.report_screenshot_cancel()}
    </Button>
    <Button
      bind:ref={captureButton}
      aria-describedby={hintId}
      disabled={capture.phase === "capturing"}
      onclick={() => void capture.take()}
    >
      {m.report_capture()}
    </Button>
  </section>
{/if}
