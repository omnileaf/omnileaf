<script lang="ts">
  import { onMount } from "svelte";

  import { holdBack } from "#lib/navigation/overlay-back.ts";
  import { m } from "#lib/paraglide/messages.js";

  let {
    id,
    oncancel,
  }: {
    id: string;
    oncancel: () => void;
  } = $props();

  let frame: HTMLDialogElement;

  onMount(() => {
    frame.showModal();
    const captureId = id;
    const { dataset } = document.body;
    dataset.reportCaptureActive = captureId;
    const releaseBack = holdBack(oncancel);
    return () => {
      releaseBack();
      if (dataset.reportCaptureActive === captureId) {
        delete dataset.reportCaptureActive;
      }
    };
  });
</script>

<dialog
  bind:this={frame}
  data-report-capture={id}
  aria-label={m.report_screenshot_taking()}
  {oncancel}
>
  <div
    aria-hidden="true"
    class="absolute inset-x-none inset-bs-none block-sm"
    style:background-color={`#${id.slice(0, 6)}`}
  ></div>
  <div
    aria-hidden="true"
    class="absolute inset-x-none inset-be-none block-sm"
    style:background-color={`#${id.slice(-6)}`}
  ></div>
</dialog>

<style>
  dialog[open] {
    position: fixed;
    inset: 0;
    width: 100vw;
    height: 100dvh;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    overflow: hidden;
    background: transparent;
    visibility: visible;
  }

  :global(body[data-report-capture-active] [data-report-capture-safe]) {
    visibility: visible;
  }

  dialog::backdrop {
    background: transparent;
  }

  :global(body[data-report-capture-active])
    :global(
      *:not(
        [data-report-capture-safe],
        [data-report-capture-safe] *,
        [data-report-capture],
        [data-report-capture] *
      )
    ),
  :global(body[data-report-capture-active])
    :global(
      :is(
        input,
        textarea,
        select,
        [contenteditable],
        pre,
        img,
        canvas,
        video,
        iframe,
        [data-page-notice-slot],
        [role="alert"],
        [role="status"],
        [role="tooltip"],
        [popover]
      )
    ),
  :global(body[data-report-capture-active])
    :global(
      :is(
          [data-page-notice-slot],
          [role="alert"],
          [role="status"],
          [role="tooltip"],
          [popover]
        )
        *
    ) {
    visibility: hidden !important;
  }
</style>
