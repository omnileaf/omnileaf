<script lang="ts">
  import { untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import type { Platform } from "#lib/ipc/bindings.ts";
  import { drawForWidth } from "#lib/page/look-width.ts";
  import {
    ScreenshotMode,
    setScreenshotMode,
  } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";

  import { ReaderChrome, setReaderChrome } from "./reader-chrome.svelte.ts";
  import { readerSettings } from "./reader-settings.svelte.ts";
  import { setSmartFeatures, SmartFeatures } from "./smart-features.svelte.ts";
  import {
    setSkipUpNextSetting,
    SkipUpNextSetting,
  } from "#lib/up-next/skip-up-next.svelte.ts";
  import ReadingSettings from "./ReadingSettings.svelte";
  import { SeriesReadingDirection } from "./reading-direction.svelte.ts";

  const SAVED_PAGE = 47;
  const SERIES = "0190a3e4-0000-8000-8000-0000000000a1";

  let {
    platform,
    canUseMyPace = true,
    isLocked,
  }: {
    platform: Platform;
    canUseMyPace?: boolean;
    isLocked?: boolean | undefined;
  } = $props();

  const chrome = untrack(() => new ReaderChrome(platform));
  setReaderChrome(chrome);
  drawForWidth(chrome.lookWidth);
  setSmartFeatures(new SmartFeatures(undefined));
  setScreenshotMode(
    new ScreenshotMode(
      undefined,
      { now: () => 0, at: () => () => undefined },
      { setOn: () => Promise.resolve(), reportFailure: () => undefined },
    ),
  );
  setSkipUpNextSetting(new SkipUpNextSetting(undefined));

  const settings = untrack(() => readerSettings(SERIES));
  const values = new SvelteMap<string, string>();
  const reading = new SeriesReadingDirection(
    {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    },
    SERIES,
    null,
    null,
  );

  let isOpen = $state(true);
  let holdsProgress = $state(untrack(() => isLocked));
  const progressLock = $derived(
    holdsProgress === undefined
      ? undefined
      : {
          savedPage: holdsProgress ? SAVED_PAGE : undefined,
          onToggle: (isOn: boolean) => {
            holdsProgress = isOn;
          },
        },
  );
  let readerPage = $state<HTMLButtonElement>();
</script>

<main>
  <button bind:this={readerPage} type="button">Page 1</button>
  <ReadingSettings
    {isOpen}
    {settings}
    {reading}
    seriesTitle="Sample Series"
    {canUseMyPace}
    {progressLock}
    onRotate={() => undefined}
    onClose={() => {
      isOpen = false;
    }}
    onReturnToPage={() => {
      readerPage?.focus();
    }}
  />
</main>
