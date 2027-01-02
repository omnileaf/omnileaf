<script lang="ts" generics="Option extends string">
  import type { LucideProps } from "@lucide/svelte";
  import type { Component, Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import {
    RadioGroup,
    RadioGroupItem,
  } from "#lib/components/ui/radio-group/index.ts";

  import { WindowWidth } from "./breakpoints";
  import { LINUX_SEGMENTS } from "./linux-segments";
  import { currentPlatform, hasNativeLook, phoneOf } from "./platform";
  import { followFittingColumns, followLineOfItsOwn } from "./segment-columns";
  import SegmentFace from "./SegmentFace.svelte";

  type Size = "small" | "regular";

  interface Props {
    readonly options: readonly Option[];
    readonly labels: Record<Option, () => string>;
    readonly icons?: Record<Option, Component<LucideProps>> | undefined;
    readonly chosen: Option;
    readonly disabledOptions?: readonly Option[];
    readonly labelledBy: string;
    readonly describedBy?: string | undefined;
    readonly size?: Size;
    readonly isFullWidth?: boolean;
    readonly hugsLabels?: boolean;
    readonly isAtRowEnd?: boolean;
    readonly isSetupRow?: boolean;
    readonly hasWindowsLook?: boolean;
    readonly hasEqualColumns?: boolean;
    readonly spansLastRow?: boolean;
    readonly fitsOneRowByWidest?: boolean;
    readonly onChoose: (option: Option) => void;
    readonly onFit?: ((isOneRow: boolean) => void) | undefined;
    readonly class?: ClassValue;
    readonly segmentClass?: ClassValue;
    /** The padding segments shrink to before they wrap into rows. */
    readonly tightSegmentClass?: string | undefined;
    readonly crowded?: Snippet | undefined;
  }

  const LOOKS = {
    small: {
      track:
        "gap-xs rounded-field p-xs large:rounded-small-control large:p-segment-track",
      capped: "",
      segment: "rounded-small-control min-block-segment large:rounded-segment",
      onRow: "flex-auto desktop:large:min-block-segment-compact",
      face: "gap-icon-gap px-sm text-detail large:text-caption",
      icon: "large:block-segment-icon-desktop large:inline-segment-icon-desktop",
    },
    regular: {
      track: "gap-2xs rounded-card p-2xs",
      capped:
        "touch:medium:max-inline-segmented-touch desktop:max-inline-segmented",
      segment: "rounded-tile min-block-option",
      onRow: "flex-1",
      face: "text-callout",
      icon: "",
    },
  } satisfies Record<
    Size,
    Record<"track" | "capped" | "segment" | "onRow" | "face" | "icon", string>
  >;

  const LINUX_LOOK = {
    track: LINUX_SEGMENTS.track,
    segment: "rounded-full",
    oneRow: "min-block-segment-pill before:-inset-y-segment-reach",
    wrapped: {
      track: "gap-y-xs rounded-field",
      segment: "min-block-segment-item",
    },
    onRow: "flex-auto",
    face: "gap-icon-gap px-segment-inline text-small",
    tightestFace: "px-xs",
    icon: "",
  };

  const RAISED_SEGMENT = {
    chosen: "bg-raised font-semibold text-foreground shadow-raised",
    idle: "font-medium text-foreground hover:bg-hover",
  };

  const NATIVE_LOOK = {
    track:
      "gap-native-segmented-gap rounded-native-segmented bg-native-segmented-track p-native-segmented-inset",
    segment: "rounded-native-segment min-block-native-segment",
    ends: "first-of-type:rounded-s-native-segment-end last-of-type:rounded-e-native-segment-end",
    face: "gap-sm px-native-segment-inline text-native-segment leading-native-segment tracking-native-segment",
    chosenCorner: "rounded-native-segment-selected",
    chosen:
      "bg-native-segment-selected font-native-segment-selected text-native-on-segment-selected shadow-native-segment-lift macos:inactive:bg-native-control-fill-pressed macos:inactive:text-foreground",
    unchosen:
      "bg-native-segment-fill font-native-segment text-native-on-segment",
  };

  const ANDROID_SEGMENT = {
    motion: "transition-shape",
    pressed:
      "active:rounded-android-sm first-of-type:active:rounded-s-native-segment-end last-of-type:active:rounded-e-native-segment-end",
    pillPressed: "active:rounded-android-sm",
    wrappedEnds:
      "first-of-type:rounded-ss-native-segment-end last-of-type:rounded-e-native-segment-end",
    wrappedPressed:
      "active:rounded-android-sm first-of-type:active:rounded-ss-native-segment-end last-of-type:active:rounded-e-native-segment-end",
    focus:
      "focus-visible:outline-(length:--focus-ring-width) focus-visible:outline-(color:--focus-ring-color) focus-visible:outline-offset-(--focus-ring-offset)",
    disabled:
      "data-disabled:bg-native-control-disabled data-disabled:text-native-on-control-disabled",
    chosenLayer:
      "active:tint-native-segment-selected-pressed focus-visible:tint-native-segment-selected-pressed",
    unchosenLayer:
      "active:tint-native-segment-pressed focus-visible:tint-native-segment-pressed",
  };

  const SHARED_SEGMENT = {
    motion: "transition-control",
    disabled: "data-disabled:opacity-50",
  };

  const HUGGING = {
    track: "inline-fit",
    segment: "flex-auto",
    face: "px-native-segment-hugging-inline",
  };

  const PILL_ROWS = {
    track: "gap-xs",
    segment: "rounded-full",
  };

  const ANDROID_WRAPPED_CORNER =
    "rounded-[calc(var(--spacing-touch-target)/2)]";

  const IOS_WRAPPED_TRACK_CORNER =
    "rounded-[calc(var(--spacing-touch-target)/2+var(--spacing-native-segmented-inset))]";

  const ANDROID_PHONE_SMALL_FACE =
    "max-medium:gap-sm max-medium:px-lg max-medium:text-native-segment max-medium:leading-native-segment max-medium:tracking-native-segment";

  const ANDROID_PHONE_REGULAR = {
    face: "max-medium:px-lg",
    onRow: "max-medium:flex-auto",
    tightestFace: "max-medium:px-md",
  };

  const RULER =
    "invisible absolute inset-x-none inset-bs-none flex overflow-hidden block-none";

  const MACOS_SMALL = {
    track: "min-block-native-button-small rounded-native-button-small",
    segment:
      "min-block-native-button-small px-sm text-native-button-small leading-native-button-small",
    corners:
      "rounded-native-button-small first-of-type:rounded-s-native-button-small last-of-type:rounded-e-native-button-small",
  };

  const EQUAL_COLUMNS = {
    track: "grid-flow-col auto-cols-fr",
    segment: "min-inline-none",
  };

  const WINDOWS_LOOK = {
    track:
      "gap-px rounded-windows-control border border-windows-stroke bg-native-segmented-track",
    segment:
      "rounded-windows-control border border-transparent min-block-segment-item",
    face: "px-md text-label",
    chosen:
      "border-windows-stroke bg-native-segment-selected text-native-on-segment-selected after:absolute after:inset-be-none after:inset-s-1/2 after:-translate-x-1/2 after:rounded-full after:bg-windows-accent after:block-windows-indicator after:inline-windows-indicator-length forced-colors:after:bg-native-on-segment-selected rtl:after:translate-x-1/2",
    unchosen: "text-foreground hover:bg-hover",
  };

  let {
    options,
    labels,
    icons,
    chosen,
    disabledOptions = [],
    labelledBy,
    describedBy,
    size = "regular",
    isFullWidth = false,
    hugsLabels = false,
    isAtRowEnd = false,
    isSetupRow = false,
    hasWindowsLook = false,
    hasEqualColumns = false,
    spansLastRow = false,
    fitsOneRowByWidest = false,
    onChoose,
    onFit,
    class: className,
    segmentClass,
    tightSegmentClass,
    crowded,
  }: Props = $props();

  const platform = currentPlatform();
  const isLinux = platform === "linux";
  const look = $derived(
    isLinux ? { ...LINUX_LOOK, capped: LOOKS[size].capped } : LOOKS[size],
  );
  const isNative = hasNativeLook(platform);
  const isAndroid = platform === "android";
  const segmentLook = isAndroid ? ANDROID_SEGMENT : SHARED_SEGMENT;
  const sharedSegment = isLinux ? LINUX_SEGMENTS : RAISED_SEGMENT;
  const isMacos = platform === "macos";
  const isMacosSmall = $derived(isMacos && size === "small");
  const usesNativeTokens = isNative || isMacos;
  const hasEqualMacosColumns = $derived(isMacos && hasEqualColumns);
  const isWindows = $derived(
    platform === "windows" &&
      (hasWindowsLook || (size === "regular" && isSetupRow)),
  );
  const face = $derived.by(() => {
    if (isWindows) {
      return WINDOWS_LOOK.face;
    }
    if (isMacosSmall) {
      return "";
    }
    if (platform === "android" && size === "small") {
      return `${look.face} ${ANDROID_PHONE_SMALL_FACE}`;
    }
    if (usesNativeTokens && size === "regular") {
      if (hugsLabels) {
        return `${NATIVE_LOOK.face} ${HUGGING.face}`;
      }
      return isAndroid
        ? `${NATIVE_LOOK.face} ${ANDROID_PHONE_REGULAR.face}`
        : NATIVE_LOOK.face;
    }
    return look.face;
  });

  const width = new WindowWidth();
  const isRoomyOnPhone = $derived(
    phoneOf(platform, width.current) === "android" &&
      size === "regular" &&
      !hugsLabels,
  );
  const givesUpPadding = $derived(
    isLinux || isRoomyOnPhone || tightSegmentClass !== undefined,
  );
  const rulerFace = $derived(
    isLinux
      ? cn(face, LINUX_LOOK.tightestFace)
      : isRoomyOnPhone
        ? cn(face, ANDROID_PHONE_REGULAR.tightestFace)
        : face,
  );

  function onRowOf(): string {
    if (hasEqualMacosColumns) {
      return EQUAL_COLUMNS.segment;
    }
    if (hugsLabels) {
      return HUGGING.segment;
    }
    if (isAndroid && size === "regular") {
      return `${look.onRow} ${ANDROID_PHONE_REGULAR.onRow}`;
    }
    return isMacosSmall ? "flex-auto" : look.onRow;
  }

  let track = $state<HTMLElement | null>(null);
  let ruler: HTMLElement | undefined = $state();
  let roomyRuler: HTMLElement | undefined = $state();
  let fittedColumns: number | undefined = $state();
  let roomyColumns: number | undefined = $state();
  const isRoomy = $derived(
    roomyColumns === undefined || roomyColumns === options.length,
  );
  const columns = $derived.by(() => {
    const tightest = fittedColumns ?? options.length;
    return tightest === options.length || roomyColumns === undefined
      ? tightest
      : roomyColumns;
  });
  const isOneRow = $derived(columns === options.length);
  const isTight = $derived(!isRoomy && isOneRow);
  const segmentFace = $derived(isTight ? rulerFace : face);
  const isCrowded = $derived(crowded !== undefined && !isOneRow);
  const isPillRows = $derived(spansLastRow && !isOneRow);
  const isAndroidWrapped = $derived(isAndroid && !isOneRow);
  const lastSpan = $derived(
    isPillRows ? columns - ((options.length - 1) % columns) : 1,
  );

  function pressedCorners(isChosen: boolean): string {
    if (isPillRows) {
      return ANDROID_SEGMENT.pillPressed;
    }
    return isAndroidWrapped && !isChosen
      ? ANDROID_SEGMENT.wrappedPressed
      : ANDROID_SEGMENT.pressed;
  }

  $effect(() => {
    if (track === null || ruler === undefined) {
      return;
    }
    return followFittingColumns(
      track,
      ruler,
      (fitted) => {
        fittedColumns = fitted;
      },
      {
        fitsOneRowByWidest: hasEqualMacosColumns || fitsOneRowByWidest,
        spansLastRow,
        room: isAtRowEnd ? (track.parentElement ?? undefined) : undefined,
      },
    );
  });

  $effect(() => {
    if (!givesUpPadding || track === null || roomyRuler === undefined) {
      return;
    }
    return followFittingColumns(
      track,
      roomyRuler,
      (fitted) => {
        roomyColumns = fitted;
      },
      {
        fitsOneRowByWidest,
        spansLastRow,
        room: isAtRowEnd ? (track.parentElement ?? undefined) : undefined,
      },
    );
  });

  let hasLineOfItsOwn = $state(false);

  $effect(() => {
    if (!isAtRowEnd || track === null) {
      return;
    }
    return followLineOfItsOwn(track, (isOwnLine) => {
      hasLineOfItsOwn = isOwnLine;
    });
  });

  $effect(() => {
    if (fittedColumns !== undefined) {
      onFit?.(isOneRow);
    }
  });
</script>

<RadioGroup
  bind:ref={track}
  {options}
  {chosen}
  {onChoose}
  orientation="horizontal"
  aria-labelledby={labelledBy}
  aria-describedby={describedBy}
  style={isOneRow
    ? undefined
    : `grid-template-columns: repeat(${String(columns)}, minmax(0, 1fr))`}
  class={[
    isCrowded ? "invisible absolute inset-x-none" : "relative",
    isOneRow && !hasEqualMacosColumns ? "flex" : "grid",
    hasEqualMacosColumns && isOneRow && EQUAL_COLUMNS.track,
    usesNativeTokens
      ? [
          NATIVE_LOOK.track,
          isMacosSmall && MACOS_SMALL.track,
          platform === "ios" && !isOneRow && IOS_WRAPPED_TRACK_CORNER,
          isPillRows && PILL_ROWS.track,
        ]
      : isWindows
        ? WINDOWS_LOOK.track
        : [
            "bg-chip",
            look.track,
            isLinux && !isOneRow && LINUX_LOOK.wrapped.track,
          ],
    !isFullWidth && look.capped,
    hugsLabels && HUGGING.track,
    isAtRowEnd && [
      "shrink-0",
      hasLineOfItsOwn && "grow",
      !isOneRow && "basis-full",
    ],
    className,
  ]}
>
  {#each options as option, index (option)}
    <RadioGroupItem
      value={option}
      style={index === options.length - 1 && lastSpan > 1
        ? `grid-column: span ${String(lastSpan)}`
        : undefined}
      disabled={disabledOptions.includes(option)}
      class={[
        "relative flex items-center justify-center data-disabled:pointer-events-none",
        segmentLook.motion,
        segmentLook.disabled,
        isAndroid && [pressedCorners(chosen === option), ANDROID_SEGMENT.focus],
        isNative
          ? "native-target"
          : "before:absolute before:inset-x-none before:-inset-y-xs",
        isMacos && "segment-divider focus-visible:outline-offset-1",
        isMacos && chosen !== option && "hover:bg-native-control-fill-hover",
        usesNativeTokens
          ? [
              isPillRows || (isAndroidWrapped && chosen === option)
                ? "min-block-native-segment"
                : [
                    NATIVE_LOOK.segment,
                    isAndroidWrapped
                      ? ANDROID_SEGMENT.wrappedEnds
                      : NATIVE_LOOK.ends,
                  ],
              isMacosSmall && MACOS_SMALL.segment,
            ]
          : isWindows
            ? WINDOWS_LOOK.segment
            : [
                look.segment,
                isLinux &&
                  (isOneRow ? LINUX_LOOK.oneRow : LINUX_LOOK.wrapped.segment),
              ],
        segmentFace,
        isOneRow
          ? [onRowOf(), "text-nowrap"]
          : "min-inline-none touch:min-block-touch-target",
        usesNativeTokens
          ? chosen === option
            ? [
                isAndroidWrapped
                  ? ANDROID_WRAPPED_CORNER
                  : NATIVE_LOOK.chosenCorner,
                NATIVE_LOOK.chosen,
              ]
            : NATIVE_LOOK.unchosen
          : isWindows
            ? chosen === option
              ? WINDOWS_LOOK.chosen
              : WINDOWS_LOOK.unchosen
            : chosen === option
              ? sharedSegment.chosen
              : sharedSegment.idle,
        isMacosSmall && MACOS_SMALL.corners,
        isAndroid &&
          (chosen === option
            ? ANDROID_SEGMENT.chosenLayer
            : ANDROID_SEGMENT.unchosenLayer),
        isPillRows && (isAndroid ? ANDROID_WRAPPED_CORNER : PILL_ROWS.segment),
        segmentClass,
        isTight && tightSegmentClass,
      ]}
    >
      <SegmentFace
        label={labels[option]()}
        icon={icons?.[option]}
        iconClass={look.icon}
        isShown
        reservesIdleWeight={isLinux}
      />
    </RadioGroupItem>
  {/each}
  <span bind:this={ruler} aria-hidden="true" class={RULER}>
    {@render copies(rulerFace, tightSegmentClass)}
  </span>
  {#if givesUpPadding}
    <span bind:this={roomyRuler} aria-hidden="true" class={RULER}>
      {@render copies(face)}
    </span>
  {/if}
</RadioGroup>
{#if isCrowded}
  {@render crowded?.()}
{/if}

{#snippet copies(copyFace: string, tightClass?: string)}
  {#each options as option (option)}
    <span
      class={cn(
        "flex flex-none items-center",
        isAndroid && "font-native-segment",
        copyFace,
        isMacosSmall && MACOS_SMALL.segment,
        segmentClass,
        tightClass,
      )}
    >
      <SegmentFace
        label={labels[option]()}
        icon={icons?.[option]}
        iconClass={look.icon}
        isShown={false}
        reservesIdleWeight={isLinux}
      />
    </span>
  {/each}
{/snippet}
