<script lang="ts">
  import type { AnimationGroup } from "#lib/appearance/animations.svelte.ts";
  import { NativeSelect } from "#lib/components/ui/native-select/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { lookWidth } from "#lib/page/look-width.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import DependentSettings from "#lib/settings/DependentSettings.svelte";
  import SettingChoiceRow from "#lib/settings/SettingChoiceRow.svelte";

  import { TAP_ZONE_ACTION_NAMES, TAP_ZONE_NAMES } from "./reader-names.ts";
  import {
    type ReaderLook,
    TAP_ZONES,
    type TapZones,
  } from "./reader-settings.svelte.ts";
  import {
    swapTapZone,
    TAP_ZONE_ACTIONS,
    TAP_ZONE_POSITIONS,
    type TapZoneAction,
    type TapZonePosition,
  } from "./tap-zone-mapping.ts";
  import type { SettingChoiceControl } from "./setting-choice-control.ts";
  import SheetChoiceRow from "./SheetChoiceRow.svelte";
  import { SETTING_LABEL, SHEET_ROW_NOTE } from "./sheet-row-look.ts";
  import TapZoneTiles from "./TapZoneTiles.svelte";
  import { fixedTapZones } from "./tap-zones.ts";

  type TapZoneSetting = "tapZones" | "customTapZones";

  let {
    settings,
    labelledBy,
    isChosenElsewhere = false,
    control = "toggle",
    usesAndroidRow = false,
    group = "navigation",
    isDivided = false,
  }: {
    settings: {
      readonly look: Pick<ReaderLook, TapZoneSetting>;
      change<Key extends TapZoneSetting>(
        key: Key,
        value: ReaderLook[Key],
      ): void;
    };
    labelledBy?: string;
    /** Whether a list outside this part chooses the zones. */
    isChosenElsewhere?: boolean;
    control?: SettingChoiceControl;
    usesAndroidRow?: boolean;
    group?: AnimationGroup;
    isDivided?: boolean;
  } = $props();

  const id = $props.id();
  const isLinux = currentPlatform() === "linux";
  const androidPhone = new AndroidPhone(lookWidth());
  const isSheetRow = $derived(control === "rows");
  const usesZoneRows = $derived(usesAndroidRow && androidPhone.isOn);
  const row =
    "grid grid-cols-2 items-center gap-x-md py-setting-grid-pad min-block-setting-grid-row";
  const field =
    "block-auto min-block-panel-field py-xs touch:min-block-native-target [&>span]:wrap-anywhere [&>span]:whitespace-normal";
  const option =
    "touch:min-block-native-target [&>span]:wrap-anywhere [&>span]:whitespace-normal";
  const positionNames = {
    left: m.reader_tap_zone_left,
    middle: m.reader_tap_zone_middle,
    right: m.reader_tap_zone_right,
  };
  const look = $derived(settings.look);
  const mapping = $derived(fixedTapZones(look.tapZones, look.customTapZones));
  const shownMapping = lastShown(() => mapping);
  const choices = $derived(
    TAP_ZONES.map((value) => ({ value, label: TAP_ZONE_NAMES[value]() })),
  );
  const actions = $derived(
    TAP_ZONE_ACTIONS.map((value) => ({
      value,
      label: TAP_ZONE_ACTION_NAMES[value](),
    })),
  );

  function assign(position: TapZonePosition, action: TapZoneAction): void {
    settings.change(
      "customTapZones",
      swapTapZone(look.customTapZones, position, action),
    );
  }

  function choose(zones: TapZones): void {
    settings.change("tapZones", zones);
  }
</script>

{#if usesAndroidRow}
  <SettingChoiceRow
    title={m.reader_tap_zones()}
    value={TAP_ZONE_NAMES[look.tapZones]()}
    {choices}
    chosen={look.tapZones}
    onChoose={choose}
  />
{:else if labelledBy !== undefined && isLinux}
  <SegmentedControl
    options={TAP_ZONES}
    labels={TAP_ZONE_NAMES}
    chosen={look.tapZones}
    {labelledBy}
    isFullWidth
    class="my-sm"
    onChoose={choose}
  />
{:else if labelledBy !== undefined}
  <NativeSelect
    aria-labelledby={labelledBy}
    class="inline-full"
    fieldClass={field}
    optionClass={option}
    usesAppMenu
    value={look.tapZones}
    {choices}
    onChoose={choose}
  />
{:else if isSheetRow}
  <SheetChoiceRow
    label={m.reader_tap_zones()}
    value={look.tapZones}
    {choices}
    onChoose={choose}
  />
{:else if !isChosenElsewhere}
  <div data-slot="setting-row" class={row}>
    <label id="{id}-label" for={id} class="{SETTING_LABEL} wrap-anywhere">
      {m.reader_tap_zones()}
    </label>
    <NativeSelect
      {id}
      aria-labelledby="{id}-label"
      class="justify-self-end inline-full max-inline-setting-control"
      fieldClass={field}
      optionClass={option}
      usesAppMenu
      value={look.tapZones}
      {choices}
      onChoose={choose}
    />
  </div>
{/if}

{#snippet swapHelp()}
  <p
    id="{id}-swap"
    class={isSheetRow ? SHEET_ROW_NOTE : "text-caption text-muted"}
  >
    {isSheetRow && androidPhone.isOn
      ? m.reader_tap_zones_swap_short()
      : m.reader_tap_zones_swap()}
  </p>
{/snippet}

<DependentSettings
  {group}
  {isDivided}
  isShown={mapping !== undefined}
  class="flex flex-col"
>
  <DependentSettings
    {group}
    isShown={look.tapZones === "custom" && usesZoneRows}
    class="flex flex-col"
  >
    {@render swapHelp()}
    {#each TAP_ZONE_POSITIONS as position (position)}
      <SettingChoiceRow
        aria-describedby="{id}-swap"
        title={positionNames[position]()}
        value={TAP_ZONE_ACTION_NAMES[look.customTapZones[position]]()}
        choices={actions}
        chosen={look.customTapZones[position]}
        onChoose={(action: TapZoneAction) => {
          assign(position, action);
        }}
      />
    {/each}
  </DependentSettings>
  <div
    class={[
      "flex flex-col pbe-sm",
      !isSheetRow && "gap-sm",
      usesAndroidRow && !usesZoneRows && "px-lg",
    ]}
  >
    <DependentSettings
      {group}
      isShown={look.tapZones === "custom" && !usesZoneRows}
      class={["flex flex-col", !isSheetRow && "gap-sm"]}
    >
      {@render swapHelp()}
      {#each TAP_ZONE_POSITIONS as position (position)}
        {const select = $derived({
          id: `${id}-${position}`,
          "aria-describedby": `${id}-swap`,
          value: look.customTapZones[position],
          choices: actions,
          onChoose: (action: TapZoneAction) => {
            assign(position, action);
          },
        })}
        {#if isSheetRow}
          <SheetChoiceRow {...select} label={positionNames[position]()} />
        {:else}
          <div class={row}>
            <label
              id="{select.id}-label"
              for={select.id}
              class="{SETTING_LABEL} wrap-anywhere"
            >
              {positionNames[position]()}
            </label>
            <NativeSelect
              {...select}
              aria-labelledby="{select.id}-label"
              class="justify-self-end inline-full max-inline-setting-control"
              fieldClass={field}
              optionClass={option}
              usesAppMenu
            />
          </div>
        {/if}
      {/each}
    </DependentSettings>
    {#if isSheetRow}
      <TapZoneTiles {positionNames} actions={shownMapping.current} />
    {:else}
      <ul
        dir="ltr"
        aria-label={m.reader_tap_zones_preview()}
        class="flex divide-x divide-border rounded-control border border-border bg-chip"
      >
        {#each TAP_ZONE_POSITIONS as position (position)}
          <li
            class="flex flex-1 flex-col items-center gap-2xs px-xs py-sm text-center wrap-anywhere min-inline-none"
          >
            <span dir="auto" class="text-caption text-muted">
              {positionNames[position]()}
            </span>
            <span dir="auto" class="text-small">
              {shownMapping.current === undefined
                ? ""
                : TAP_ZONE_ACTION_NAMES[shownMapping.current[position]]()}
            </span>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</DependentSettings>
