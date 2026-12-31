<script lang="ts">
  import { Hand, MousePointerClick } from "@lucide/svelte";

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

  import {
    type GuideNamePlace,
    type GuideNamesStart,
    readerGuideLook,
  } from "./reader-guide-look.ts";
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
    readerGuideLook(chrome.platform, chrome.width, chrome.isOnPhoneOnItsSide),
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
  const L_SHAPE_PLACES = ["top", "left", "middle", "right"] as const;

  interface ZoneNames {
    readonly start: GuideNamesStart;
    readonly names: readonly {
      readonly place: GuideNamePlace;
      readonly words: string;
    }[];
  }

  const zoneNames = $derived.by((): ZoneNames => {
    if (isStrip) {
      return {
        start: "rows",
        names: [
          { place: "top", words: m.reader_scroll_up() },
          { place: "alone", words: m.reader_show_controls() },
        ],
      };
    }
    if (mapping !== undefined) {
      return {
        start: "columns",
        names: TAP_ZONE_POSITIONS.map((place) => ({
          place,
          words: TAP_ZONE_ACTION_NAMES[mapping[place]](),
        })),
      };
    }
    if (zones === "edges") {
      return {
        start: "columns",
        names: edges.map(({ side, label }) => ({ place: side, words: label })),
      };
    }
    if (zones === "lShape") {
      return {
        start: "rows",
        names: L_SHAPE_PLACES.flatMap((place, index) => {
          const zone = lShapeZones[index];
          return zone === undefined
            ? []
            : [
                {
                  place,
                  words:
                    zone.kind === "turn"
                      ? TURN_LABELS[zone.turn]()
                      : m.reader_show_controls(),
                },
              ];
        }),
      };
    }
    return {
      start: "middle",
      names: [{ place: "alone", words: m.reader_guide_off_zone() }],
    };
  });

  const wording = $derived(isStrip ? stripWording : zoneWording);
</script>

{#snippet zoneName(words: string)}
  {#if look.names === undefined}
    {words}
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
        {@render zoneName(zone.label)}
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
        {#if look.names === undefined}
          <span dir="auto">{TAP_ZONE_ACTION_NAMES[mapping[position]]()}</span>
        {/if}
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
        {@render zoneName(zone.label)}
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
          {@render zoneName(TURN_LABELS[zone.turn]())}
        </div>
      {:else}
        <div class={look.controlsZone}>
          {@render zoneName(m.reader_show_controls())}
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
      {@render zoneName(m.reader_guide_off_zone())}
    </div>
  </div>
{/if}
{#if look.names === undefined}
  {@render card()}
{:else}
  <div class={look.names.column}>
    <div class={look.names.room[zoneNames.start]}></div>
    <div aria-hidden="true" dir="ltr" class={look.names.list[zoneNames.start]}>
      {#each zoneNames.names as { place, words } (place)}
        <span
          data-zone-name
          dir="auto"
          class={[look.names.name, look.names.places[place]]}
        >
          {words}
        </span>
      {/each}
    </div>
    <div class={look.names.gap}></div>
    {@render card()}
  </div>
{/if}
{#snippet card()}
  <Card
    role="note"
    aria-labelledby={titleId}
    class={[
      "flex flex-col py-lg shadow-reader-glass expanded:inset-x-none expanded:mx-auto expanded:inline-reader-guide-wide",
      look.place,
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
    <CardFooter class={["px-lg expanded:justify-end", look.footer]}>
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
{/snippet}
