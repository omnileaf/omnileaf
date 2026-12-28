<script lang="ts">
  import {
    ArrowLeft,
    ArrowLeftRight,
    ArrowRight,
    ChevronDown,
    Scan,
  } from "@lucide/svelte";
  import { DropdownMenu } from "bits-ui";

  import {
    DropdownMenuContent,
    DropdownMenuRadioItem,
  } from "#lib/components/ui/dropdown-menu/index.ts";
  import { cn } from "#lib/components/cn.ts";
  import { takeBackWithinScreen } from "#lib/navigation/back-within-screen.ts";
  import { m } from "#lib/paraglide/messages.js";

  import {
    type AutoMarkRoom,
    quickSettingLook,
  } from "#lib/reader/quick-setting.ts";
  import { getReaderChrome } from "#lib/reader/reader-chrome.svelte.ts";
  import QuickSettingIcon from "#lib/reader/QuickSettingIcon.svelte";
  import { readerPopupLook } from "#lib/reader/reader-popup-look.ts";
  import {
    DIRECTION_CHOICES,
    type DirectionChoice,
    type ReadingModeChoice,
    type SeriesReadingDirection,
  } from "#lib/reader/reading-direction.svelte.ts";

  const DIRECTION_NAMES = {
    leftToRight: m.reader_left_to_right,
    rightToLeft: m.reader_right_to_left,
  } as const;
  const AUTOMATIC_NAMES = {
    leftToRight: m.reader_direction_automatic_left_to_right,
    rightToLeft: m.reader_direction_automatic_right_to_left,
  } as const;
  const HIDDEN_AUTO_MARK = {
    inline: "invisible",
    behind: "hidden",
  } as const satisfies Record<AutoMarkRoom, string>;
  const CHOICE_ICONS = {
    automatic: Scan,
    leftToRight: ArrowRight,
    rightToLeft: ArrowLeft,
  } as const;

  let {
    reading,
    seriesTitle,
    onOpenChange,
  }: {
    reading: SeriesReadingDirection;
    seriesTitle: string;
    onOpenChange: (isOpen: boolean) => void;
  } = $props();

  const chrome = getReaderChrome();
  const look = $derived(quickSettingLook(chrome.platform, chrome.width));
  const popup = $derived(readerPopupLook(chrome.platform, chrome.width));
  let isOpen = $state(false);

  $effect(() => {
    if (!isOpen) {
      return;
    }
    return takeBackWithinScreen(() => {
      isOpen = false;
      onOpenChange(false);
    });
  });

  function automaticName(): string {
    return reading.automaticMode === "longStrip"
      ? m.reader_direction_automatic_long_strip()
      : AUTOMATIC_NAMES[reading.automaticDirection]();
  }

  function choiceName(choice: DirectionChoice): string {
    return choice === "automatic" ? automaticName() : DIRECTION_NAMES[choice]();
  }

  function choose(value: string): void {
    const choice = DIRECTION_CHOICES.find((candidate) => candidate === value);
    if (choice !== undefined) {
      reading.choose(choice);
    }
  }
</script>

{#snippet words(choice: ReadingModeChoice)}
  {const showsAutoMark = $derived(choice === "automatic")}
  <span class={look.words}>
    <span class="grid min-inline-none">
      {#each ["leftToRight", "rightToLeft"] as const as shown (shown)}
        <span
          class={[
            "col-start-1 row-start-1",
            look.directionName,
            reading.direction !== shown && "invisible",
          ]}
          aria-hidden={reading.direction !== shown}
        >
          {DIRECTION_NAMES[shown]()}
        </span>
      {/each}
    </span>
    <span
      class={[
        look.autoMark,
        !showsAutoMark && HIDDEN_AUTO_MARK[look.autoMarkRoom],
      ]}
      aria-hidden={!showsAutoMark}
    >
      {m.reader_direction_auto()}
    </span>
  </span>
{/snippet}

<DropdownMenu.Root bind:open={isOpen} {onOpenChange}>
  <DropdownMenu.Trigger
    class={cn(
      look.button,
      reading.direction === "rightToLeft"
        ? look.lit
        : isOpen && popup.isPressedWhileOpen && look.open,
    )}
  >
    <QuickSettingIcon
      name="arrow-left-right"
      fallback={ArrowLeftRight}
      {look}
    />
    {#if look.autoMarkRoom === "behind"}
      <span class="grid items-start justify-items-center max-inline-full">
        <span class="invisible col-start-1 row-start-1 grid" aria-hidden="true">
          {@render words("automatic")}
        </span>
        <span class="col-start-1 row-start-1 grid">
          {@render words(reading.choice)}
        </span>
      </span>
    {:else}
      {@render words(reading.choice)}
    {/if}
    {#if look.hasChevron}
      <ChevronDown
        size={look.iconSize}
        aria-hidden="true"
        class="hidden shrink-0 opacity-50 expanded:block"
      />
    {/if}
  </DropdownMenu.Trigger>
  <DropdownMenuContent
    to="main"
    aria-label={m.reader_direction()}
    sideOffset={popup.openerGap}
    collisionPadding={popup.screenEdgeGap}
    class={popup.menu}
  >
    <p class={popup.menuHeading}>
      {m.reader_direction()}
    </p>
    <DropdownMenu.RadioGroup value={reading.choice} onValueChange={choose}>
      {#each DIRECTION_CHOICES as choice (choice)}
        {const Icon = $derived(CHOICE_ICONS[choice])}
        <DropdownMenuRadioItem value={choice}>
          <span class={popup.choice}>
            <Icon
              size={popup.choiceIconSize}
              aria-hidden="true"
              class={choice === reading.choice
                ? undefined
                : popup.otherChoiceIcon}
            />
            {choiceName(choice)}
          </span>
        </DropdownMenuRadioItem>
      {/each}
    </DropdownMenu.RadioGroup>
    <DropdownMenu.Separator class={popup.menuRule} />
    <p class={popup.menuNote}>
      {reading.isDetected
        ? m.reader_direction_found({ series: seriesTitle })
        : m.reader_direction_remembered({ series: seriesTitle })}
    </p>
  </DropdownMenuContent>
</DropdownMenu.Root>
