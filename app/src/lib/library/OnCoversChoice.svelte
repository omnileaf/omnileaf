<script lang="ts">
  import type { OnCovers, Platform } from "#lib/ipc/bindings.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { AndroidPhone } from "./android-phone.svelte";
  import { marksDownloadsOn } from "./downloaded-marks";
  import { ANDROID_FILTER_HEADING } from "./filter-sheet-look";
  import { type GroupLook, PLAIN_GROUP_LOOK } from "./group-look";
  import { countsVolumesAndChapters } from "./series-count-line";
  import ViewSwitchRow from "./ViewSwitchRow.svelte";

  interface Choice {
    readonly name: keyof OnCovers;
    readonly label: () => string;
    readonly isOfferedOn?: (
      platform: Platform,
      isAndroidPhone: boolean,
    ) => boolean;
  }

  const CHOICES: readonly Choice[] = [
    { name: "showsUnreadCount", label: m.library_on_covers_unread_count },
    {
      name: "showsVolumeAndChapterCounts",
      label: m.library_on_covers_volume_and_chapter_counts,
      isOfferedOn: countsVolumesAndChapters,
    },
    { name: "showsLanguage", label: m.library_on_covers_language },
    {
      name: "showsReadingProgress",
      label: m.library_on_covers_reading_progress,
    },
    {
      name: "showsDownloaded",
      label: m.library_on_covers_downloaded,
      isOfferedOn: (platform, isAndroidPhone) =>
        !isAndroidPhone && marksDownloadsOn(platform),
    },
    {
      name: "showsContinueButton",
      label: m.library_on_covers_continue_button,
    },
  ];

  let {
    onCovers,
    onChoose,
    look = PLAIN_GROUP_LOOK,
    isMaterial = false,
  }: {
    onCovers: OnCovers;
    onChoose: (name: keyof OnCovers, isShown: boolean) => void;
    look?: GroupLook;
    isMaterial?: boolean;
  } = $props();

  const platform = currentPlatform();
  const android = new AndroidPhone();
  const isAndroidPhone = $derived(android.isOn && !android.isTablet);
  const choices = $derived(
    CHOICES.filter(
      ({ isOfferedOn }) => isOfferedOn?.(platform, isAndroidPhone) ?? true,
    ),
  );
  const headingId = $props.id();
  const usesItemRow = $derived(isMaterial || look.itemRows);
</script>

<section
  role="group"
  aria-labelledby={headingId}
  class={["flex flex-col", look.section]}
>
  <h3
    id={headingId}
    class={isMaterial
      ? ANDROID_FILTER_HEADING
      : [look.heading, look.followingHeading]}
  >
    {m.library_on_covers()}
  </h3>
  <div class={isMaterial ? "flex flex-col" : look.group}>
    {#each choices as choice (choice.name)}
      <ViewSwitchRow
        {usesItemRow}
        label={choice.label()}
        isOn={onCovers[choice.name]}
        onToggle={(isShown: boolean) => {
          onChoose(choice.name, isShown);
        }}
      />
    {/each}
  </div>
</section>
