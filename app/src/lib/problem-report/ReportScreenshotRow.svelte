<script lang="ts">
  import { Camera } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { tick } from "svelte";

  import { afterNavigate } from "$app/navigation";
  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { alertLook } from "#lib/components/ui/dialog/alert-look.ts";
  import {
    DialogContent,
    DialogTitle,
  } from "#lib/components/ui/dialog/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { marksAndroidPhoneActionRow } from "#lib/notices/toast-room.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import IncludedRow from "./IncludedRow.svelte";
  import type { CaptureStart, ReportCapture } from "./report-capture.svelte.ts";

  const PANEL =
    "inset-none m-auto flex flex-col gap-md overflow-auto rounded-card bg-background p-lg shadow-raised block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit";
  const PHONE_PANEL =
    "max-medium:gap-lg max-medium:bg-dialog max-medium:shadow-dialog max-medium:inline-android-dialog-limit max-medium:max-block-android-dialog-limit";
  const PICTURE = "object-contain inline-full min-block-none";
  const PHONE_PICTURE =
    "max-medium:self-center max-medium:rounded-list-cover max-medium:outline max-medium:-outline-offset-1 max-medium:outline-border max-medium:inline-auto max-medium:max-inline-full max-medium:block-report-screenshot-check";

  let { capture }: { capture: ReportCapture } = $props();

  const look = alertLook(currentPlatform());

  const screenshot = $derived(capture.screenshot);
  let isPreviewShown = $state(false);
  const preview = $derived(
    screenshot.checking ?? (isPreviewShown ? screenshot.accepted : undefined),
  );
  const hasScreenshot = $derived(screenshot.accepted !== undefined);
  const hint = $derived(
    hasScreenshot ? m.report_screenshot_taken() : m.report_screenshot_go(),
  );

  let addButton = $state<HTMLElement | null>(null);
  let retakeButton = $state<HTMLElement | null>(null);
  let thumbnailButton = $state<HTMLButtonElement | null>(null);
  let focusAfterClose: "thumbnail" | "start" = "start";

  function start(startedBy: CaptureStart): void {
    void capture.start(startedBy);
  }

  function close(): void {
    isPreviewShown = false;
    screenshot.cancelCheck();
  }

  async function focusRow(target: "thumbnail" | "start"): Promise<void> {
    await tick();
    if (screenshot.accepted === undefined) {
      addButton?.focus();
    } else if (target === "thumbnail") {
      thumbnailButton?.focus();
    } else {
      retakeButton?.focus();
    }
  }

  afterNavigate(() => {
    if (capture.focusOnReturn === "start") {
      capture.focusOnReturn = undefined;
      void focusRow("start");
    }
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
        onclick={() => {
          start("retake");
        }}
      >
        <Icon name="camera" />
      </Button>
      <Switch
        class="native-target flex shrink-0 items-center justify-center min-block-native-target min-inline-native-target"
        checked={screenshot.included}
        onCheckedChange={(isIncluded) => {
          if (!isIncluded) {
            screenshot.leaveOut();
            void focusRow("start");
          }
        }}
        aria-label={m.report_screenshot_include()}
      />
    {:else}
      <Button
        bind:ref={addButton}
        variant="plain"
        onclick={() => {
          start("add");
        }}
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
        focusAfterClose = "thumbnail";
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
        class="pointer-events-none absolute inset-none rounded-list-cover border border-cover-edge android:max-medium:border-native-menu-rule"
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
    overlayClass={look.scrim}
    onCloseAutoFocus={(event: Event) => {
      event.preventDefault();
      void focusRow(focusAfterClose);
      focusAfterClose = "start";
    }}
    class={cn(PANEL, look.surface, PHONE_PANEL)}
  >
    <DialogTitle class={cn(look.title, "max-medium:pbe-none")}>
      {m.report_screenshot_check()}
    </DialogTitle>
    <Dialog.Description class={cn("text-detail text-muted", look.description)}>
      {m.report_screenshot_local()}
    </Dialog.Description>
    {#if preview !== undefined}
      {const image = $derived(preview)}
      {#key image.id}
        <img
          src={image.source}
          alt={m.report_screenshot_taken()}
          class={cn(PICTURE, PHONE_PICTURE)}
          {@attach (element: HTMLImageElement) => {
            void screenshot.decodePreview(image.id, element);
          }}
        />
      {/key}
    {/if}
    <div
      {@attach marksAndroidPhoneActionRow}
      class={cn("flex flex-wrap justify-end gap-sm", look.actions)}
    >
      {#if screenshot.checking !== undefined}
        <Button variant="plain" class={look.cancel} onclick={close}>
          {m.report_screenshot_cancel()}
        </Button>
        <Button
          class={look.confirm}
          disabled={!screenshot.canAccept}
          onclick={() => {
            focusAfterClose = "thumbnail";
            isPreviewShown = false;
            screenshot.accept();
          }}
        >
          {m.report_screenshot_use()}
        </Button>
      {:else}
        <Button class={look.confirm} onclick={close}>
          {m.report_screenshot_done()}
        </Button>
      {/if}
    </div>
  </DialogContent>
</Dialog.Root>
