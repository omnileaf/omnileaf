<script lang="ts">
  import { SlidersHorizontal, X } from "@lucide/svelte";
  import { Dialog } from "bits-ui";
  import { MediaQuery } from "svelte/reactivity";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { DrawerContent } from "#lib/components/ui/drawer/index.ts";
  import { sheetDragZone } from "#lib/components/ui/drawer/sheet.ts";
  import { EXPANDED_QUERY } from "#lib/page/breakpoints.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    READER_GLASS,
    READER_ICON_SIZE,
    readerButton,
    readerIconSize,
  } from "./reader-bar.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { ReaderSettings } from "./reader-settings.svelte.ts";
  import ReadingSettingsContent from "./ReadingSettingsContent.svelte";
  import type { SeriesReadingDirection } from "./reading-direction.svelte.ts";
  import { holdsFocusFor } from "./pane-focus.ts";
  import { readingSettingsSheetLook } from "./reading-settings-look.ts";
  import { WINDOWS_FLYOUT } from "./windows-reader-bar.ts";

  let {
    isOpen,
    settings,
    reading,
    seriesTitle,
    canUseMyPace,
    onClose,
  }: {
    isOpen: boolean;
    settings: ReaderSettings;
    reading: SeriesReadingDirection;
    seriesTitle: string;
    canUseMyPace: boolean;
    onClose: () => void;
  } = $props();

  const isWide = new MediaQuery(EXPANDED_QUERY);
  const titleId = $props.id();
  const chrome = getReaderChrome();
  const sheet = $derived(
    readingSettingsSheetLook(chrome.platform, chrome.width),
  );
</script>

{#if isWide.current || chrome.isCommandBar}
  {#if isOpen}
    <aside
      {@attach chrome.isCommandBar ? holdsFocusFor("settings") : undefined}
      aria-labelledby={titleId}
      class={cn(
        chrome.isCommandBar ? WINDOWS_FLYOUT : READER_GLASS,
        "absolute inset-e-reader-edge inset-bs-reader-settings-top inset-be-reader-edge flex flex-col inline-reader-settings",
      )}
    >
      <div
        class="flex items-center gap-sm border-be border-border px-lg min-block-reader-top-wide"
      >
        <SlidersHorizontal
          size={readerIconSize(chrome.platform)}
          aria-hidden="true"
        />
        <h2 id={titleId} class="flex-1 text-body font-semibold">
          {m.reader_settings()}
        </h2>
        <Button
          type="button"
          look="icon"
          iconOnly
          label={m.reader_settings_close()}
          class={readerButton(chrome.platform, chrome.width)}
          onclick={onClose}
        >
          <X size={readerIconSize(chrome.platform)} aria-hidden="true" />
        </Button>
      </div>
      <div class="flex-1 overflow-y-auto p-lg">
        <ReadingSettingsContent
          {settings}
          {reading}
          {seriesTitle}
          {canUseMyPace}
        />
      </div>
    </aside>
  {/if}
{:else}
  <Dialog.Root
    open={isOpen}
    onOpenChange={(open: boolean) => {
      if (!open) {
        onClose();
      }
    }}
  >
    <DrawerContent
      to="main"
      movesWith="reader"
      backdrop={sheet.backdrop}
      onDismiss={onClose}
      stops={sheet.stops?.[
        reading.mode === "longStrip" ? "longStrip" : "paged"
      ]}
      class={[sheet.height, sheet.surface]}
    >
      <div {...sheetDragZone} class={sheet.header}>
        {#if sheet.hasBadge}
          <span
            class="flex items-center justify-center rounded-shadcn-control bg-chip block-reader-dense inline-reader-dense"
          >
            <SlidersHorizontal size={READER_ICON_SIZE} aria-hidden="true" />
          </span>
        {/if}
        <DialogTitle class={sheet.title}>
          {m.reader_settings()}
        </DialogTitle>
        {#if sheet.hasDone}
          <Button
            type="button"
            look="bar-icon"
            class="px-md font-medium min-block-touch-target"
            onclick={onClose}
          >
            {m.reader_settings_done()}
          </Button>
        {/if}
      </div>
      <div class={["overflow-y-auto pbe-sheet-bottom", sheet.list, sheet.body]}>
        <ReadingSettingsContent
          {settings}
          {reading}
          {seriesTitle}
          {canUseMyPace}
        />
      </div>
    </DrawerContent>
  </Dialog.Root>
{/if}
