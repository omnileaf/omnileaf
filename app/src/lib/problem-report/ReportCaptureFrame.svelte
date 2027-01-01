<script lang="ts">
  import { onMount } from "svelte";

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
    const captureId = id;
    const { dataset } = document.body;
    dataset.reportCaptureActive = captureId;
    frame.showModal();
    return () => {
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
  }

  dialog::backdrop {
    background: transparent;
  }

  :global(body[data-report-capture-active] *),
  :global(body[data-report-capture-active] *::before),
  :global(body[data-report-capture-active] *::after) {
    transition: none !important;
    animation: none !important;
  }

  :global(body[data-report-capture-active])
    :global(
      :is(
        input,
        textarea,
        select,
        [contenteditable]:not([contenteditable="false"])
      )
    ) {
    color: transparent !important;
    -webkit-text-fill-color: transparent !important;
    text-shadow: none !important;
  }

  :global(body[data-report-capture-active])
    :global(
      :is(
        img,
        picture,
        video,
        canvas,
        iframe,
        embed,
        object,
        image,
        [data-report-capture-hidden],
        [data-report-capture-blanked],
        [data-notice-region],
        [data-page-notice-slot],
        [data-tooltip-content]
      )
    ),
  :global(body[data-report-capture-active])
    :global(
      :is(
          [data-report-capture-hidden],
          [data-report-capture-blanked],
          [data-notice-region],
          [data-page-notice-slot],
          [data-tooltip-content]
        )
        *
    ) {
    visibility: hidden !important;
  }
</style>
