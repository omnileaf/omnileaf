<script lang="ts">
  import { Hand, MousePointerClick } from "@lucide/svelte";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    Card,
    CardDescription,
    CardFooter,
    CardHeader,
    CardTitle,
  } from "#lib/components/ui/card/index.ts";
  import { keepsToastsAbovePageCard } from "#lib/notices/toast-room.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { readerGuideLook, stripGuideLook } from "./reader-guide-look.ts";
  import { getReaderChrome } from "./reader-chrome.svelte.ts";
  import type { TapZones } from "./reader-settings.svelte.ts";
  import {
    inReadingOrder,
    type PageTurn,
    type ReadingDirection,
  } from "./reading-direction.svelte.ts";
  import {
    RIGHT_HAND_ZONES,
    TAP_ZONE_POSITIONS,
    type TapZoneMapping,
    type TapZonePosition,
  } from "./tap-zone-mapping.ts";
  import { TAP_ZONE_ACTION_NAMES } from "./reader-names.ts";
  import {
    fixedTapZones,
    L_SHAPE_GRIDS,
    lShapeBottomFor,
    tapZonesFor,
  } from "./tap-zones.ts";

  const ICON_SIZE = 20;
  const TURN_LABELS = {
    next: m.reader_next_page,
    previous: m.reader_previous_page,
  } satisfies Record<PageTurn, () => string>;

  let {
    direction,
    zones = "edges",
    customZones = RIGHT_HAND_ZONES,
    isStrip = false,
    isTouch,
    onDone,
  }: {
    direction: ReadingDirection;
    zones?: TapZones;
    customZones?: TapZoneMapping;
    isStrip?: boolean;
    isTouch: boolean;
    onDone: () => void;
  } = $props();

  const titleId = $props.id();
  const chrome = getReaderChrome();
  const look = $derived(
    isStrip
      ? stripGuideLook(chrome.platform, chrome.width, chrome.isOnPhoneOnItsSide)
      : readerGuideLook(chrome.platform, chrome.width),
  );
  const isReversed = $derived(direction === "rightToLeft");
  const lShapeBottom = $derived(
    lShapeBottomFor(chrome.platform, chrome.windowWidth),
  );
  const lShapeZones = $derived(
    tapZonesFor(
      "lShape",
      {
        left: inReadingOrder("previous", direction),
        right: inReadingOrder("next", direction),
      },
      lShapeBottom,
    ),
  );
  const edgesBody = $derived(
    isTouch
      ? isReversed
        ? m.reader_guide_tap_body_rtl()
        : m.reader_guide_tap_body()
      : isReversed
        ? m.reader_guide_click_body_rtl()
        : m.reader_guide_click_body(),
  );
  const edges = $derived([
    {
      side: "left" as const,
      label: isReversed ? m.reader_next_page() : m.reader_previous_page(),
      isControls: false,
    },
    {
      side: "middle" as const,
      label: m.reader_show_controls(),
      isControls: true,
    },
    {
      side: "right" as const,
      label: isReversed ? m.reader_previous_page() : m.reader_next_page(),
      isControls: false,
    },
  ]);
  const stripZones = $derived([
    { label: m.reader_scroll_up(), isControls: false },
    { label: m.reader_show_controls(), isControls: true },
    { label: m.reader_scroll_down(), isControls: false },
  ]);
  const stripWording = $derived(
    isTouch
      ? {
          title: m.reader_guide_strip_tap_title(),
          body: m.reader_guide_strip_tap_body(),
        }
      : {
          title: m.reader_guide_strip_click_title(),
          body: m.reader_guide_strip_click_body(),
        },
  );
  const mapping = $derived(fixedTapZones(zones, customZones));
  const edgeTitle = $derived(
    isTouch ? m.reader_guide_tap_title() : m.reader_guide_click_title(),
  );
  const zoneWording = $derived.by(() => {
    if (mapping !== undefined) {
      return {
        title: edgeTitle,
        body: m.reader_guide_zone_mapping({
          left: TAP_ZONE_ACTION_NAMES[mapping.left](),
          middle: TAP_ZONE_ACTION_NAMES[mapping.middle](),
          right: TAP_ZONE_ACTION_NAMES[mapping.right](),
        }),
      };
    }
    if (zones === "lShape") {
      return { title: m.reader_guide_l_title(), body: m.reader_guide_l_body() };
    }
    if (zones === "off") {
      return {
        title: m.reader_guide_off_title(),
        body: m.reader_guide_off_body(),
      };
    }
    return { title: edgeTitle, body: edgesBody };
  });
  const L_SHAPE_SIDES = [undefined, "left", undefined, "right"] as const;

  function lShapeSide(index: number): string | undefined {
    const side = L_SHAPE_SIDES[index];
    return side === undefined ? undefined : look.sideNames[side];
  }

  function columnName(position: TapZonePosition): string {
    return position === "middle"
      ? look.name
      : cn(look.name, look.sideNames[position], look.columnName);
  }

  const wording = $derived(isStrip ? stripWording : zoneWording);
</script>

{#snippet zoneName(words: string, className: string)}
  {#if className === ""}
    {words}
  {:else}
    <span class={className}>{words}</span>
  {/if}
{/snippet}

{#if isStrip}
  <div
    aria-hidden="true"
    class={[
      "pointer-events-none absolute inset-none grid grid-strip-zones",
      look.overlay,
    ]}
  >
    {#each stripZones as zone, index (zone.label)}
      <div
        class={index === stripZones.length - 1
          ? look.stripEndZone
          : [zone.isControls ? look.controlsZone : look.zone, "items-center"]}
      >
        {@render zoneName(zone.label, look.name)}
      </div>
    {/each}
  </div>
{:else if mapping !== undefined}
  <div
    aria-hidden="true"
    dir="ltr"
    class={["pointer-events-none absolute inset-none flex", look.overlay]}
  >
    {#each TAP_ZONE_POSITIONS as position (position)}
      <div
        class={[
          "flex-1 wrap-anywhere min-inline-none",
          mapping[position] === "controls" ? look.controlsZone : look.zone,
        ]}
      >
        <span dir="auto" class={columnName(position)}>
          {TAP_ZONE_ACTION_NAMES[mapping[position]]()}
        </span>
      </div>
    {/each}
  </div>
{:else if zones === "edges"}
  <div
    aria-hidden="true"
    dir="ltr"
    class={["pointer-events-none absolute inset-none flex", look.overlay]}
  >
    {#each edges as zone (zone.side)}
      <div class={zone.isControls ? look.controlsEdgeZone : look.edgeZone}>
        {@render zoneName(zone.label, columnName(zone.side))}
      </div>
    {/each}
  </div>
{:else if zones === "lShape"}
  <div
    aria-hidden="true"
    dir="ltr"
    class={[
      "pointer-events-none absolute inset-none",
      L_SHAPE_GRIDS[lShapeBottom],
      look.overlay,
    ]}
  >
    {#each lShapeZones as zone, index (index)}
      {#if zone.kind === "turn"}
        <div
          class={[
            index === lShapeZones.length - 1 ? look.bottomZone : look.zone,
            zone.place,
          ]}
        >
          {@render zoneName(
            TURN_LABELS[zone.turn](),
            cn(look.name, lShapeSide(index)),
          )}
        </div>
      {:else}
        <div class={look.controlsZone}>
          {@render zoneName(m.reader_show_controls(), look.name)}
        </div>
      {/if}
    {/each}
  </div>
{:else}
  <div
    aria-hidden="true"
    class={["pointer-events-none absolute inset-none flex", look.overlay]}
  >
    <div class={[look.offZone, "flex-1 items-center"]}>
      {@render zoneName(m.reader_guide_off_zone(), look.name)}
    </div>
  </div>
{/if}
<Card
  role="note"
  aria-labelledby={titleId}
  class={[
    "absolute inset-s-reader-side-start inset-e-reader-side-end flex flex-col py-lg shadow-reader-glass expanded:inset-x-none expanded:mx-auto expanded:inline-reader-guide-wide",
    look.card,
  ]}
  {@attach keepsToastsAbovePageCard}
>
  <CardHeader class={look.header}>
    <div class="flex items-center gap-sm">
      {#if look.hasBadge}
        <span
          class="flex items-center justify-center rounded-shadcn-control bg-chip block-reader-dense inline-reader-dense"
        >
          {#if isTouch}
            <Hand size={ICON_SIZE} aria-hidden="true" />
          {:else}
            <MousePointerClick size={ICON_SIZE} aria-hidden="true" />
          {/if}
        </span>
      {/if}
      <CardTitle id={titleId} class={look.title}>
        {wording.title}
      </CardTitle>
    </div>
    <CardDescription class={look.body}>{wording.body}</CardDescription>
  </CardHeader>
  <CardFooter class="px-lg expanded:justify-end">
    <Button
      type="button"
      {...look.doneButton}
      class={look.done}
      onclick={onDone}
    >
      {m.reader_guide_done()}
    </Button>
  </CardFooter>
</Card>
