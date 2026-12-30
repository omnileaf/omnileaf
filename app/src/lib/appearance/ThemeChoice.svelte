<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { CHOICE_ROW } from "#lib/first-launch/choice-row.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import type { Glyph } from "#lib/page/glyph.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";
  import SegmentedControl from "#lib/page/SegmentedControl.svelte";
  import {
    FLUSH_BLEED,
    FLUSH_HEADING,
  } from "#lib/settings/android-flush-look.ts";
  import {
    IOS_BARE_ROW,
    IOS_GROUP,
    IOS_GROUP_HEADING,
    IOS_NOTE,
    IOS_PLATE,
  } from "#lib/settings/ios-group-look.ts";

  import { THEME_PREFERENCES, type ThemePreference } from "./theme";
  import { getThemeSetting } from "./theme.svelte";

  const THEME_LABELS = {
    system: m.theme_system,
    light: m.theme_light,
    dark: m.theme_dark,
  } satisfies Record<ThemePreference, () => string>;

  const ICON_SIZE = 20;

  const ANDROID_SETTINGS = {
    section: FLUSH_BLEED,
    title: FLUSH_HEADING,
    hint: "px-lg mbe-lg text-native-row-subtitle text-muted",
    control: "mx-lg mbe-sm",
  };

  type Placement = "settings" | "first-launch" | "setup-row";

  const LOOKS = {
    settings: {
      section:
        "gap-sm touch:max-medium:rounded-list touch:max-medium:border touch:max-medium:border-border touch:max-medium:bg-card touch:max-medium:p-list-row",
      title:
        "font-semibold touch:medium:text-label touch:medium:text-muted desktop:text-footnote desktop:text-muted",
      hint: "text-footnote text-muted touch:medium:order-last desktop:order-last",
      control: "",
    },
    "first-launch": {
      section: "gap-sm",
      title:
        "font-semibold ios:medium:text-muted desktop:text-footnote desktop:text-muted touch:text-label ios:max-medium:font-bold android:font-medium",
      hint: "order-last text-footnote text-muted android:text-native-first-launch-note/native-first-launch-note android:font-native-first-launch-note android:tracking-native-first-launch-note",
      control: "",
    },
    "setup-row": {
      section: CHOICE_ROW.section,
      title: CHOICE_ROW.title,
      hint: CHOICE_ROW.hint,
      control: CHOICE_ROW.control,
    },
  } satisfies Record<
    Placement,
    Record<"section" | "title" | "hint" | "control", string>
  >;

  let {
    title,
    hint,
    isHintShown = true,
    placement = "settings",
    icon: Icon,
    class: className,
  }: {
    title: string;
    icon?: Glyph;
    hint?: Snippet | undefined;
    isHintShown?: boolean;
    placement?: Placement;
    class?: ClassValue;
  } = $props();

  const android = androidListLook();
  const look = $derived(
    android.isOn && placement === "settings"
      ? ANDROID_SETTINGS
      : LOOKS[placement],
  );

  const isIosGroup = $derived(
    currentPlatform() === "ios" && placement === "settings",
  );
  const theme = getThemeSetting();
  const headingId = $props.id();
  const hintId = `${headingId}-hint`;
</script>

{#snippet themes()}
  <SegmentedControl
    options={THEME_PREFERENCES}
    labels={THEME_LABELS}
    chosen={theme.preference}
    labelledBy={headingId}
    describedBy={hint === undefined || !isHintShown ? undefined : hintId}
    isSetupRow={placement === "setup-row"}
    class={look.control}
    onChoose={(preference: ThemePreference) => {
      theme.choose(preference);
    }}
  />
{/snippet}

{#if isIosGroup}
  <section aria-labelledby={headingId} class={[IOS_GROUP, className]}>
    <h2 id={headingId} class={IOS_GROUP_HEADING}>{title}</h2>
    <div class={IOS_PLATE}>
      <div class={IOS_BARE_ROW}>{@render themes()}</div>
    </div>
    {#if hint !== undefined}
      <p
        id={hintId}
        aria-hidden={isHintShown ? undefined : "true"}
        class={[IOS_NOTE, !isHintShown && "invisible"]}
      >
        {@render hint()}
      </p>
    {/if}
  </section>
{:else}
  <section
    data-settings-group
    aria-labelledby={headingId}
    class={[
      placement !== "setup-row" && "flex flex-col",
      look.section,
      className,
    ]}
  >
    {#if placement === "setup-row" && Icon !== undefined}
      <span aria-hidden="true" class={CHOICE_ROW.icon}>
        <Icon size={ICON_SIZE} />
      </span>
    {/if}
    <h2 id={headingId} class={look.title}>
      {title}
    </h2>
    {#if hint !== undefined}
      <p
        id={hintId}
        aria-hidden={isHintShown ? undefined : "true"}
        class={[look.hint, !isHintShown && "invisible"]}
      >
        {@render hint()}
      </p>
    {/if}
    {@render themes()}
  </section>
{/if}
