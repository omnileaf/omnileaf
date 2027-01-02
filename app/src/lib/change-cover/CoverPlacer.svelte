<script lang="ts">
  import { untrack } from "svelte";
  import { SvelteMap } from "svelte/reactivity";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { marksActionRow } from "#lib/notices/toast-room.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale, getTextDirection } from "#lib/paraglide/runtime.js";
  import type { Size } from "#lib/reader/page-fit.ts";
  import ProgressSlider from "#lib/reader/ProgressSlider.svelte";
  import { PHONE_SETTING_SLIDERS } from "#lib/reader/setting-slider-look.ts";

  import type { CoverPlacerLook } from "./change-cover-look.ts";
  import type { CoverProblem } from "./cover-change.svelte.ts";
  import {
    firstPlacing,
    isSmall,
    LEAST_ZOOM,
    MOST_ZOOM,
    wholeSize,
    ZOOM_STEP,
    zoomedTo,
    zoomOf,
  } from "./cover-placing.ts";
  import {
    type CoverSource,
    type FacingPages,
    firstPlaceOf,
    type PageSide,
    placedCover,
    type PlacedCover,
    sourceUrl,
  } from "./cover-source.ts";
  import type { PlacedPart } from "./cover-touch.ts";
  import CoverStage from "./CoverStage.svelte";

  let {
    source,
    facing,
    look,
    isSetting,
    problem,
    onSet,
    onSide,
    onCancel,
    onUnavailable,
  }: {
    source: CoverSource;
    /** Both pages to choose from, when the reader showed two. */
    facing: FacingPages | undefined;
    look: CoverPlacerLook;
    isSetting: boolean;
    /** Why the cover couldn't be set as placed. */
    problem: CoverProblem | undefined;
    onSet: (cover: PlacedCover) => void;
    onSide: (side: PageSide) => void;
    onCancel: () => void;
    onUnavailable: () => void;
  } = $props();

  const SAID_ICON_SIZE = 20;
  const slider = PHONE_SETTING_SLIDERS.android;
  const percent = $derived(
    new Intl.NumberFormat(getLocale(), { style: "percent" }),
  );
  const SIDES: readonly PageSide[] = ["left", "right"];
  const SIDE_LABELS = {
    left: m.cover_place_left,
    right: m.cover_place_right,
  } satisfies Record<PageSide, () => string>;

  const id = $props.id();
  /** Where each page was left, so that going to the other one and back loses nothing. */
  const placements = new SvelteMap<CoverSource, PlacedPart>();
  const placed = $derived(placements.get(source));
  const zoom = $derived(
    placed === undefined
      ? LEAST_ZOOM
      : Math.round(zoomOf(placed.placing, placed.size)),
  );

  const PROBLEM_WORDS = {
    failed: m.cover_change_failed,
    notConnected: m.reader_not_connected,
  } satisfies Record<CoverProblem, () => string>;

  /** What stands in the place of the hint. */
  const said = $derived.by(
    (): { readonly icon: IconName; readonly words: string } | undefined => {
      if (problem !== undefined) {
        return { icon: "circle-alert", words: PROBLEM_WORDS[problem]() };
      }
      return placed !== undefined && isSmall(placed.placing)
        ? { icon: "info", words: m.cover_place_small() }
        : undefined;
    },
  );

  /** A picture is placed by its whole size where that is known, since the app may draw it smaller. */
  function shown(drawn: Size): void {
    const size = wholeSize(drawn, source.size);
    if (placed === undefined) {
      placements.set(source, {
        size,
        placing: firstPlacing(size, firstPlaceOf(source)),
      });
    }
  }

  function zoomTo(asked: number): void {
    if (placed !== undefined) {
      const { size, placing } = placed;
      placements.set(source, {
        size,
        placing: zoomedTo(placing, size, asked),
      });
    }
  }

  function set(): void {
    if (placed !== undefined) {
      onSet(placedCover(source, placed.size, placed.placing));
    }
  }
</script>

{#snippet zoomButton(by: number)}
  <Button
    type="button"
    variant="plain"
    iconOnly
    label={by < 0 ? m.reader_zoom_out() : m.reader_zoom_in()}
    class="shrink-0 text-muted"
    disabled={placed === undefined ||
      isSetting ||
      zoom === (by < 0 ? LEAST_ZOOM : MOST_ZOOM)}
    onclick={() => {
      zoomTo(zoom + by);
    }}
  >
    <Icon name={by < 0 ? "minus" : "plus"} />
  </Button>
{/snippet}

<div class={look.root}>
  <div class={look.words}>
    {#if said === undefined}
      <p>{m.cover_place_hint()}</p>
    {/if}
    <p role="status" class="flex items-center justify-center gap-sm">
      {#if said !== undefined}
        <Icon name={said.icon} size={SAID_ICON_SIZE} class="shrink-0" />
        {said.words}
      {/if}
    </p>
  </div>
  {#key source}
    <CoverStage
      url={untrack(() => sourceUrl(source))}
      {look}
      isHeld={isSetting}
      bind:placed={
        () => placed,
        (part) => {
          if (part !== undefined) {
            placements.set(source, part);
          }
        }
      }
      onShown={shown}
      {onUnavailable}
    />
  {/key}
  {#if facing !== undefined}
    <div class={look.sides}>
      <span id="{id}-sides" class="sr-only">{m.cover_place_page()}</span>
      <SegmentedControl
        options={SIDES}
        labels={SIDE_LABELS}
        chosen={source === facing.right ? "right" : "left"}
        disabledOptions={isSetting ? SIDES : []}
        labelledBy="{id}-sides"
        hugsLabels
        onChoose={onSide}
      />
    </div>
  {/if}
  <div class={look.zoom}>
    {@render zoomButton(-ZOOM_STEP)}
    <ProgressSlider
      look={slider.slider}
      value={zoom}
      min={LEAST_ZOOM}
      max={MOST_ZOOM}
      step={1}
      dir={getTextDirection()}
      label={m.reader_shortcuts_zoom()}
      valueText={percent.format(zoom / LEAST_ZOOM)}
      inputClass={slider.input}
      class={cn(slider.root, "flex-1 min-inline-none")}
      isAmongScrolledRows
      onChange={zoomTo}
    />
    {@render zoomButton(ZOOM_STEP)}
  </div>
  <div {@attach marksActionRow} class={look.actions}>
    <Button
      type="button"
      variant="primary"
      size="large"
      disabled={placed === undefined}
      isBusy={isSetting}
      onclick={set}
    >
      {m.cover_set()}
    </Button>
    <Button
      type="button"
      variant="plain"
      disabled={isSetting}
      onclick={onCancel}
    >
      {m.library_cancel()}
    </Button>
  </div>
</div>
