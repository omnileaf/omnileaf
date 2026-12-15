<script lang="ts">
  import { Camera } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { tick } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    DialogContent,
    DialogTitle,
  } from "#lib/components/ui/dialog/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import IncludedRow from "./IncludedRow.svelte";
  import type { ReportScreenshot } from "./report-screenshot.svelte.ts";

  let { screenshot }: { screenshot: ReportScreenshot } = $props();

  let isPreviewShown = $state(false);
  const preview = $derived(
    screenshot.checking ?? (isPreviewShown ? screenshot.accepted : undefined),
  );
  const hasScreenshot = $derived(screenshot.accepted !== undefined);
  const hint = $derived(
    screenshot.failed
      ? m.report_screenshot_failed()
      : hasScreenshot
        ? m.report_screenshot_taken()
        : m.report_screenshot_local(),
  );

  let addButton = $state<HTMLElement | null>(null);
  let retakeButton = $state<HTMLElement | null>(null);
  let thumbnailButton = $state<HTMLButtonElement | null>(null);
  let isPreviewFromThumbnail = false;
  let wasCapturing = false;

  function close(): void {
    isPreviewShown = false;
    screenshot.cancelCheck();
  }

  function rowControl(): HTMLElement | null {
    if (screenshot.accepted === undefined) {
      return addButton;
    }
    return isPreviewFromThumbnail ? thumbnailButton : retakeButton;
  }

  async function focusRow(onlyIfLost = false): Promise<void> {
    await tick();
    const focused = document.activeElement;
    if (!onlyIfLost || focused === null || focused === document.body) {
      rowControl()?.focus();
    }
    isPreviewFromThumbnail = false;
  }

  $effect(() => {
    const isCapturing = screenshot.capturing !== undefined;
    const isChecking = screenshot.checking !== undefined;
    if (wasCapturing && !isCapturing && !isChecking) {
      void focusRow(true);
    }
    wasCapturing = isCapturing;
  });
</script>

<IncludedRow
  icon={Camera}
  iconName="camera"
  label={m.report_screenshot()}
  {hint}
  leading={hasScreenshot ? thumbnail : undefined}
>
  {#snippet action()}
    {#if hasScreenshot}
      <Button
        bind:ref={retakeButton}
        variant="plain"
        iconOnly
        label={m.report_screenshot_retake()}
        onclick={() => void screenshot.take()}
      >
        <Icon name="camera" />
      </Button>
      <Switch
        class="native-target flex shrink-0 items-center justify-center min-block-native-target min-inline-native-target"
        bind:checked={screenshot.included}
        aria-label={m.report_screenshot_include()}
      />
    {:else}
      <Button
        bind:ref={addButton}
        variant="plain"
        onclick={() => void screenshot.take()}
      >
        {m.report_screenshot_add()}
      </Button>
    {/if}
  {/snippet}
</IncludedRow>

{#snippet thumbnail()}
  {#if screenshot.accepted !== undefined}
    <button
      bind:this={thumbnailButton}
      type="button"
      class="relative flex aspect-cover shrink-0 rounded-list-cover inline-native-icon focus-visible:focus-ring"
      aria-label={m.report_screenshot_preview()}
      onclick={() => {
        isPreviewFromThumbnail = true;
        isPreviewShown = true;
      }}
    >
      <span aria-hidden="true" class="absolute -inset-md"></span>
      <img
        src={screenshot.accepted.source}
        alt=""
        class="rounded-list-cover object-cover object-top block-full inline-full"
      />
      <span
        aria-hidden="true"
        class="pointer-events-none absolute inset-none rounded-list-cover border border-cover-edge"
      ></span>
    </button>
  {/if}
{/snippet}

<Dialog.Root
  open={preview !== undefined}
  onOpenChange={(open) => {
    if (!open) {
      close();
    }
  }}
>
  <DialogContent
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      void focusRow();
    }}
    class="inset-none m-auto flex flex-col gap-md overflow-auto rounded-card bg-background p-lg shadow-raised block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit"
  >
    <DialogTitle>{m.report_screenshot_check()}</DialogTitle>
    <Dialog.Description class="text-detail text-muted">
      {m.report_screenshot_local()}
    </Dialog.Description>
    {#if preview !== undefined}
      {@const image = preview}
      {#key image.id}
        <img
          src={image.source}
          alt={m.report_screenshot_taken()}
          class="object-contain inline-full min-block-none"
          {@attach (element: HTMLImageElement) => {
            void screenshot.decodePreview(image.id, element);
          }}
        />
      {/key}
    {/if}
    <div class="flex flex-wrap justify-end gap-sm">
      {#if screenshot.checking !== undefined}
        <Button variant="plain" onclick={close}>
          {m.report_screenshot_cancel()}
        </Button>
        <Button
          disabled={!screenshot.canAccept}
          onclick={() => {
            isPreviewShown = false;
            screenshot.accept();
          }}
        >
          {m.report_screenshot_use()}
        </Button>
      {:else}
        <Button onclick={close}>{m.report_screenshot_done()}</Button>
      {/if}
    </div>
  </DialogContent>
</Dialog.Root>
