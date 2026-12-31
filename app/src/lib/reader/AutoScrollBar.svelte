<script lang="ts">
  import { Minus, Pause, Play, Plus, X } from "@lucide/svelte";

  import { cn } from "#lib/components/cn.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import type { AutoScrollSpeed } from "./auto-scroll.ts";
  import { autoScrollLook } from "./auto-scroll-look.ts";
  import { READER_ICON_SIZE } from "./reader-bar.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import { ReaderControls } from "./reader-controls.svelte.ts";
  import ReaderIcon from "./ReaderIcon.svelte";

  let {
    speed,
    chapterProgress,
    isPaused,
    isTouch,
    onToggle,
    onSlower,
    onFaster,
    onStop,
    onReturnFocus,
    onSpeed,
    isBesidePanel = false,
  }: {
    speed: AutoScrollSpeed;
    chapterProgress: number;
    isPaused: boolean;
    isTouch: boolean;
    onToggle: () => void;
    onSlower: () => void;
    onFaster: () => void;
    onStop: () => void;
    onReturnFocus: () => void;
    onSpeed: (event: MouseEvent) => void;
    isBesidePanel?: boolean;
  } = $props();

  const TUCK_AFTER_MS = 3000;
  const titleId = $props.id();
  const chrome = getReaderChrome();
  const look = $derived(autoScrollLook(chrome.platform, chrome.width));
  const toolbar = new ReaderControls(TUCK_AFTER_MS);
  const tucks = $derived(look.tucked !== null);
  const isTucked = $derived(tucks && !isPaused && !toolbar.isShown);
  let section: HTMLElement | undefined = $state();
  let readoutButton: HTMLButtonElement | undefined = $state();

  export function focusReadout(): void {
    readoutButton?.focus();
  }

  $effect(() => {
    if (!tucks) {
      return;
    }
    if (isPaused) {
      toolbar.stop();
    } else {
      toolbar.show();
    }
  });

  $effect(() => {
    if (isTucked && section?.contains(document.activeElement) === true) {
      onReturnFocus();
    }
  });

  $effect(() => () => {
    toolbar.stop();
  });

  function letGoOfTappedButton(event: MouseEvent): void {
    const tapped =
      event.target instanceof Element ? event.target.closest("button") : null;
    if (event.detail > 0 && tapped !== null) {
      tapped.blur();
    }
  }

  const tuckEvents = $derived(
    tucks
      ? {
          onpointerdown: () => {
            toolbar.show();
          },
          onfocusin: () => {
            toolbar.focused();
          },
          onclick: letGoOfTappedButton,
          onfocusout: () => {
            toolbar.blurred();
          },
          onkeydown: () => {
            toolbar.focused();
          },
        }
      : {},
  );

  function nearestHalf(count: number): number {
    return Math.round(count * 2) / 2;
  }

  const readsChapterProgress = $derived(chrome.platform === "android");
  const percent = new Intl.NumberFormat(getLocale(), {
    style: "percent",
    roundingMode: "floor",
  });
  const speedLine = $derived(
    speed.kind === "myPace"
      ? m.reader_auto_scroll_your_pace()
      : m.reader_screens_a_minute({ count: speed.screensPerMinute }),
  );
  const speedName = $derived(
    look.readoutButton !== null && speed.kind === "set"
      ? m.reader_auto_scroll_speed_readout({ count: speed.screensPerMinute })
      : undefined,
  );
  const announcement = $derived(
    isPaused ? m.reader_auto_scroll_paused() : speedLine,
  );
  const status = $derived.by(() => {
    if (!readsChapterProgress) {
      return announcement;
    }
    const through = percent.format(chapterProgress);
    return isPaused
      ? m.reader_auto_scroll_paused_at({ percent: through })
      : m.reader_auto_scroll_chapter_progress({ percent: through });
  });
  const hint = $derived.by(() => {
    if (!isTouch) {
      return isPaused ? m.reader_space_resumes() : m.reader_space_pauses();
    }
    if (isPaused) {
      return m.reader_tap_play();
    }
    if (readsChapterProgress) {
      return speedLine;
    }
    return speed.kind === "myPace"
      ? m.reader_about_pages_a_minute({
          count: nearestHalf(speed.pagesPerMinute),
        })
      : undefined;
  });
</script>

{#snippet toggle()}
  <button
    type="button"
    aria-label={isPaused
      ? m.reader_auto_scroll_play()
      : m.reader_auto_scroll_pause()}
    class={look.toggle}
    onclick={onToggle}
  >
    {#if isPaused}
      <ReaderIcon
        name="play"
        fallback={Play}
        isKit={look.hasKitIcons}
        size={READER_ICON_SIZE}
      />
    {:else}
      <ReaderIcon
        name="pause"
        fallback={Pause}
        isKit={look.hasKitIcons}
        size={READER_ICON_SIZE}
      />
    {/if}
  </button>
{/snippet}

<div
  class={cn(
    look.place,
    chrome.isOnAndroidTablet && "mx-auto max-inline-reader-toolbar",
    isBesidePanel && "inset-e-reader-beside-panel",
    isTucked && look.tucked,
  )}
>
  <div
    bind:this={section}
    role={look.role}
    aria-labelledby={titleId}
    class={look.bar}
    {...tuckEvents}
  >
    {#if look.toggleAt === "start"}
      {@render toggle()}
    {/if}
    <div class={look.readout}>
      <h2 id={titleId} class={look.caption}>
        {m.reader_auto_scroll()}
      </h2>
      <p class={look.state}>{status}</p>
      {#if hint !== undefined}
        <p class={look.caption}>{hint}</p>
      {/if}
      {#if speedName !== undefined}
        <button
          bind:this={readoutButton}
          type="button"
          aria-haspopup="dialog"
          aria-label={speedName}
          class={look.readoutButton}
          onclick={onSpeed}
        ></button>
      {/if}
    </div>
    {#if look.toggleAt === "middle"}
      {@render toggle()}
    {/if}
    <div class={look.actions}>
      {#if look.hasSpeedButtons && speed.kind === "set"}
        <button
          type="button"
          aria-label={m.reader_auto_scroll_slower()}
          class={look.speedButton}
          onclick={onSlower}
        >
          <ReaderIcon
            name="minus"
            fallback={Minus}
            isKit={look.hasKitIcons}
            size={READER_ICON_SIZE}
          />
        </button>
        <button
          type="button"
          aria-label={m.reader_auto_scroll_faster()}
          class={look.speedButton}
          onclick={onFaster}
        >
          <ReaderIcon
            name="plus"
            fallback={Plus}
            isKit={look.hasKitIcons}
            size={READER_ICON_SIZE}
          />
        </button>
      {/if}
      <button
        type="button"
        aria-label={m.reader_auto_scroll_stop()}
        class={look.stopButton}
        onclick={onStop}
      >
        <ReaderIcon
          name="x"
          fallback={X}
          isKit={look.hasKitIcons}
          size={READER_ICON_SIZE}
        />
      </button>
      {#if look.toggleAt === "end"}
        {@render toggle()}
      {/if}
    </div>
  </div>
</div>
<p class="sr-only" aria-live="polite">{announcement}</p>
