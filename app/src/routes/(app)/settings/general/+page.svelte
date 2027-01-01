<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";
  import { tick } from "svelte";

  import { resolve } from "$app/paths";
  import {
    getOpensOnSetting,
    OPENING_PLACES,
    type OpeningPlace,
  } from "#lib/general/opens-on.svelte.ts";
  import {
    getTimeFormatSetting,
    TIME_FORMATS,
    type TimeFormat,
  } from "#lib/general/time-format.svelte.ts";
  import {
    LANGUAGE_CHOICES,
    type LanguageChoice,
    languageName,
    systemLanguage,
  } from "#lib/language/language.ts";
  import { getLanguageSetting } from "#lib/language/language.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPhone } from "#lib/page/platform.ts";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import GroupedLinkRow from "#lib/settings/GroupedLinkRow.svelte";
  import GroupedSelectRow from "#lib/settings/GroupedSelectRow.svelte";
  import {
    IOS_GROUP_HEADING,
    IOS_PLATE,
  } from "#lib/settings/ios-group-look.ts";
  import ValueLinkRow from "#lib/settings/ValueLinkRow.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import SettingChoiceRow from "#lib/settings/SettingChoiceRow.svelte";
  import { radiosLook } from "#lib/settings/radios-look.ts";
  import SettingSelect from "#lib/settings/SettingSelect.svelte";
  import { CARD_HEADING, ROWS_CARD } from "#lib/settings/setting-row-look.ts";
  import SettingRadios from "#lib/settings/SettingRadios.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  import type { PageProps } from "./$types";

  const CHEVRON_SIZE = 18;
  const LANGUAGE_FIELD = "general-language";

  let { data }: PageProps = $props();

  const width = new WindowWidth();
  const onPhone = $derived(isPhone(data.appInfo.platform, width.current));
  const isIos = $derived(data.appInfo.platform === "ios");
  const isIosPhone = $derived(data.appInfo.platform === "ios" && onPhone);

  const android = androidListLook();
  const language = getLanguageSetting();
  const dateHeading = radiosLook(true).heading;
  const isMacos = currentPlatform() === "macos";
  const isLinux = currentPlatform() === "linux";
  const datesId = $props.id();
  const opensOn = getOpensOnSetting();
  const timeFormat = getTimeFormatSetting();

  const PLACE_LABELS = {
    library: m.general_opens_library(),
    history: m.general_opens_history(),
    lastBook: m.general_opens_last_book(),
  } satisfies Record<OpeningPlace, string>;

  const timeFormatChoices = $derived(
    TIME_FORMATS.map((format) => ({
      value: format,
      label: timeFormat.labels[format],
    })),
  );
  const languageChoices = $derived(
    LANGUAGE_CHOICES.map((choice) => ({
      value: choice,
      label:
        choice === "system" ? m.language_use_system() : languageName(choice),
      lang: choice === "system" ? undefined : choice,
    })),
  );

  /** A new language draws the whole window again, its list included. */
  async function chooseLanguage(value: string): Promise<void> {
    const choice = LANGUAGE_CHOICES.find((each) => each === value);
    if (choice === undefined) {
      return;
    }
    const field = document.getElementById(LANGUAGE_FIELD);
    language.choose(choice);
    await tick();
    if (field !== null && !field.isConnected) {
      document.getElementById(LANGUAGE_FIELD)?.focus();
    }
  }
</script>

<GroupedGround>
  <SectionHeading title={m.general_title()} />
  {#if isIosPhone}
    <div class="mbs-pane-gap flex flex-col gap-xl ios:max-medium:mbs-sm">
      <div class={IOS_PLATE}>
        <ValueLinkRow
          route="/(app)/settings/general/opens-on"
          label={m.general_opens_on()}
          value={PLACE_LABELS[opensOn.choice]}
        />
        <ValueLinkRow
          route="/(app)/settings/general/language"
          label={m.language_label()}
          value={languageName(getLocale())}
        />
      </div>
      <div class="flex flex-col gap-sm">
        <h2 class={IOS_GROUP_HEADING}>
          {m.general_dates_and_numbers()}
        </h2>
        <div class={IOS_PLATE}>
          <ValueLinkRow
            route="/(app)/settings/general/time-format"
            label={m.general_time_format()}
            value={timeFormat.labels[timeFormat.choice]}
          />
        </div>
      </div>
    </div>
  {:else if android.isOn}
    <div class="flex flex-col">
      <SettingRadios
        startsPage
        title={m.general_opens_on()}
        options={OPENING_PLACES}
        labels={PLACE_LABELS}
        hints={{}}
        chosen={opensOn.choice}
        onChoose={(place: OpeningPlace) => {
          opensOn.choose(place);
        }}
      />
      <div data-settings-group class="flex flex-col">
        <SettingChoiceRow
          title={m.language_label()}
          value={languageName(
            language.choice === "system" ? getLocale() : language.choice,
          )}
          valueLang={language.choice === "system"
            ? getLocale()
            : language.choice}
          choices={LANGUAGE_CHOICES.map((choice) => ({
            value: choice,
            label:
              choice === "system"
                ? m.language_use_system()
                : languageName(choice),
            lang: choice === "system" ? undefined : choice,
            hint:
              choice === "system" ? languageName(systemLanguage()) : undefined,
          }))}
          chosen={language.choice}
          onChoose={(choice: LanguageChoice) => {
            language.choose(choice);
          }}
        />
      </div>
      <div data-settings-group class="flex flex-col">
        <div class="-mx-page-start -me-page-end">
          <h2 class={dateHeading}>{m.general_dates_and_numbers()}</h2>
        </div>
        <SettingChoiceRow
          title={m.general_time_format()}
          value={timeFormat.labels[timeFormat.choice]}
          choices={timeFormatChoices}
          chosen={timeFormat.choice}
          onChoose={(format: TimeFormat) => {
            timeFormat.choose(format);
          }}
        />
      </div>
    </div>
  {:else if isMacos}
    <div class="mbs-pane-gap flex flex-col gap-lg">
      <SettingRadios
        title={m.general_opens_on()}
        options={OPENING_PLACES}
        labels={PLACE_LABELS}
        hints={{ lastBook: m.general_opens_last_book_hint() }}
        hintsAreShown={false}
        chosen={opensOn.choice}
        onChoose={(place: OpeningPlace) => {
          opensOn.choose(place);
        }}
      />
      <GroupedLinkRow
        route="/(app)/settings/general/language"
        label={m.language_label()}
        value={languageName(getLocale())}
        valueLang={getLocale()}
      />
      <GroupedSelectRow
        heading={m.general_dates_and_numbers()}
        label={m.general_time_format()}
        options={timeFormatChoices}
        value={timeFormat.choice}
        onChoose={(format: TimeFormat) => {
          timeFormat.choose(format);
        }}
      />
    </div>
  {:else if isLinux}
    <div class="mbs-pane-gap flex flex-col gap-pane-gap">
      <SettingRadios
        title={m.general_opens_on()}
        options={OPENING_PLACES}
        labels={PLACE_LABELS}
        hints={{ lastBook: m.general_opens_last_book_hint() }}
        chosen={opensOn.choice}
        onChoose={(place: OpeningPlace) => {
          opensOn.choose(place);
        }}
      />
      <div class={ROWS_CARD}>
        <SettingSelect
          id={LANGUAGE_FIELD}
          label={m.language_label()}
          options={languageChoices}
          value={language.choice}
          onChoose={(choice: string) => {
            void chooseLanguage(choice);
          }}
        />
      </div>
      <section aria-labelledby={datesId} class={ROWS_CARD}>
        <h2 id={datesId} class={CARD_HEADING}>
          {m.general_dates_and_numbers()}
        </h2>
        <SettingSelect
          label={m.general_time_format()}
          options={timeFormatChoices}
          value={timeFormat.choice}
          onChoose={(choice: string) => {
            const format = TIME_FORMATS.find((each) => each === choice);
            if (format !== undefined) {
              timeFormat.choose(format);
            }
          }}
        />
      </section>
    </div>
  {:else}
    <div class="mbs-pane-gap flex flex-col gap-pane-gap ios:max-medium:mbs-sm">
      <SettingRadios
        title={m.general_opens_on()}
        options={OPENING_PLACES}
        labels={PLACE_LABELS}
        hints={{ lastBook: m.general_opens_last_book_hint() }}
        chosen={opensOn.choice}
        onChoose={(place: OpeningPlace) => {
          opensOn.choose(place);
        }}
      />
      {#if isIos}
        <div class={IOS_PLATE}>
          <ValueLinkRow
            route="/(app)/settings/general/language"
            label={m.language_label()}
            value={languageName(getLocale())}
          />
        </div>
      {:else}
        <div
          class="rounded-list border border-border bg-card linux:border-0 linux:shadow-card-rest"
        >
          <a
            href={resolve("/(app)/settings/general/language")}
            class={[
              "flex items-center gap-md rounded-list py-xs ps-lg pe-md transition-control min-block-phone-row hover:bg-hover active:bg-pressed",
              "touch:medium:py-none touch:medium:ps-list-row touch:medium:min-block-touch-target",
              "desktop:py-none desktop:ps-list-row desktop:min-block-settings-row",
            ]}
          >
            <span class="flex-1 font-semibold desktop:text-callout">
              {m.language_label()}
            </span>
            <span
              lang={getLocale()}
              class="text-callout text-muted touch:medium:text-label desktop:text-label"
            >
              {languageName(getLocale())}
            </span>
            <ChevronRight
              size={CHEVRON_SIZE}
              class="shrink-0 text-muted rtl:-scale-x-100"
            />
          </a>
        </div>
      {/if}
      <SettingRadios
        title={m.general_time_format()}
        options={TIME_FORMATS}
        labels={timeFormat.labels}
        chosen={timeFormat.choice}
        onChoose={(format: TimeFormat) => {
          timeFormat.choose(format);
        }}
      />
    </div>
  {/if}
</GroupedGround>
