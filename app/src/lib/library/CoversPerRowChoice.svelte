<script lang="ts">
  import type { LibraryView } from "#lib/ipc/bindings.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import { AndroidPhone } from "./android-phone.svelte";
  import {
    ANDROID_VIEW_SETTING_LOOKS,
    FILTER_SETTING_LABEL_TYPE,
  } from "./filter-sheet-look";

  import CoversPerRowStepper from "./CoversPerRowStepper.svelte";
  import { SCREEN_SIZES, type ScreenSize } from "./library-view";

  type Choice = "auto" | "choose";

  const CHOICES: readonly Choice[] = ["auto", "choose"];
  const LABELS = {
    auto: m.library_covers_per_row_auto,
    choose: m.library_covers_per_row_choose,
  } satisfies Record<Choice, () => string>;
  const STEPPERS = {
    phone: "flex medium:hidden",
    tablet: "hidden medium:flex large:hidden",
    desktop: "hidden large:flex",
  } satisfies Record<ScreenSize, string>;

  const ON_UPRIGHT_TABLET = {
    phone: "hidden",
    tablet: "flex",
    desktop: "hidden",
  } satisfies Record<ScreenSize, string>;

  let {
    view,
    drawn,
    mostThatFit,
    onFit,
    onCount,
    labelClass,
    footnoteClass,
  }: {
    view: LibraryView;
    drawn: number | undefined;
    mostThatFit: number | undefined;
    onFit: (fitsToWidth: boolean) => void;
    onCount: (size: ScreenSize, count: number) => void;
    labelClass?: string | undefined;
    footnoteClass?: string | undefined;
  } = $props();

  const labelId = $props.id();
  const android = new AndroidPhone();
  const textScale = new TextScale();
  const androidLook = $derived(
    textScale.isLarge
      ? ANDROID_VIEW_SETTING_LOOKS.underName
      : ANDROID_VIEW_SETTING_LOOKS.atRowEnd,
  );
  const numbers = $derived(new Intl.NumberFormat(getLocale()));
</script>

{#if android.isOn}
  <div class={androidLook.setting}>
    {@render choice()}
    {@render underneath()}
  </div>
{:else}
  <div class="flex flex-col gap-sm">
    <div
      class="flex items-center justify-between gap-md ios:flex-col ios:items-stretch ios:medium:gap-sm"
    >
      {@render choice()}
    </div>
    {@render underneath()}
  </div>
{/if}

{#snippet choice()}
  <p
    id={labelId}
    class={android.isOn
      ? [androidLook.words, FILTER_SETTING_LABEL_TYPE]
      : (labelClass ??
        "text-body font-semibold large:text-small ios:max-large:font-regular")}
  >
    {m.library_covers_per_row()}
  </p>
  <SegmentedControl
    options={CHOICES}
    labels={LABELS}
    chosen={view.fitsCoversToWidth ? "auto" : "choose"}
    labelledBy={labelId}
    size="small"
    hasWindowsLook
    hasEqualColumns
    isAtRowEnd={android.isOn && androidLook.isAtRowEnd}
    onChoose={(choice: Choice) => {
      onFit(choice === "auto");
    }}
  />
{/snippet}

{#snippet underneath()}
  {#if view.fitsCoversToWidth}
    {#if drawn !== undefined}
      <p
        class={[
          "text-muted",
          footnoteClass ??
            (android.isOn
              ? "text-native-row-subtitle"
              : "text-small ios:max-large:text-native-row-subtitle"),
          android.isOn && androidLook.line,
        ]}
      >
        {m.library_covers_fit_width({ count: numbers.format(drawn) })}
      </p>
    {/if}
  {:else}
    {#each SCREEN_SIZES as size (size)}
      <CoversPerRowStepper
        {size}
        count={view.coversPerRow[size]}
        {drawn}
        {mostThatFit}
        class={[
          android.isTablet ? ON_UPRIGHT_TABLET[size] : STEPPERS[size],
          android.isOn && androidLook.line,
        ]}
        onCount={(count: number) => {
          onCount(size, count);
        }}
      />
    {/each}
  {/if}
{/snippet}
