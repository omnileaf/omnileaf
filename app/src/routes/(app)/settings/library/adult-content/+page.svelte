<script lang="ts">
  import { onMount } from "svelte";

  import {
    type AdultContent,
    type AdultTreatment,
    commands,
  } from "#lib/ipc/bindings.ts";
  import AdultContentChoice from "#lib/library/AdultContentChoice.svelte";
  import { NEW_ADULT_CONTENT } from "#lib/library/adult-content.ts";
  import { choiceFailures } from "#lib/library/choice-failures.ts";
  import { StoredChoice } from "#lib/library/stored-choice.svelte.ts";
  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import { FLUSH_LIST } from "#lib/settings/android-flush-look.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import { LIST_PLATE } from "#lib/settings/grouped-rows-look.ts";
  import { IOS_PLATE } from "#lib/settings/ios-group-look.ts";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import { getLibraryReturn } from "#lib/library/library-return.ts";
  import { ROWS_CARD } from "#lib/settings/setting-row-look.ts";
  import SettingSwitch from "#lib/settings/SettingSwitch.svelte";

  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();

  const libraryReturn = getLibraryReturn();
  const content = new StoredChoice<AdultContent>(
    {
      read: () => commands.libraryAdultContent(),
      store: libraryReturn.forgettingOnAdultContentChange(
        (chosen: AdultContent) => commands.setLibraryAdultContent(chosen),
      ),
      fallback: NEW_ADULT_CONTENT,
    },
    choiceFailures(getNotices()),
  );
  const android = androidListLook();
  const isMacos = currentPlatform() === "macos";
  const isIos = currentPlatform() === "ios";
  const isLinux = currentPlatform() === "linux";
  const CARD = "rounded-card border border-border bg-card";
  const plate = $derived(
    android.isOn || isIos || isLinux ? "" : isMacos ? LIST_PLATE : CARD,
  );
  const onPointer = $derived(isPointer(data.appInfo.platform));

  onMount(() => {
    void content.load();
  });
</script>

<GroupedGround>
  <SectionHeading
    title={m.adult_content_title()}
    parent={{ route: "/(app)/settings/library", title: m.library_title() }}
  />
  {#if content.reading.kind === "read"}
    {const chosen = $derived(content.reading.value)}
    <div
      class="mbs-pane-gap flex flex-col gap-pane-gap ios:max-medium:mbs-sm android:mbs-none android:gap-none macos:gap-lg"
    >
      <div class="flex flex-col gap-sm ios:gap-xl macos:gap-lg">
        <p
          class="text-footnote text-muted ios:px-lg android:text-native-row-subtitle macos:text-native-button/native-button linux:text-small"
        >
          {m.adult_content_intro()}
        </p>
        <AdultContentChoice
          chosen={chosen.treatment}
          {onPointer}
          onChoose={(treatment: AdultTreatment) => {
            content.choose({ ...chosen, treatment });
          }}
        />
      </div>
      <div
        data-settings-group
        role={android.isOn ? "list" : undefined}
        class={android.isOn
          ? FLUSH_LIST
          : isIos
            ? IOS_PLATE
            : isLinux
              ? ROWS_CARD
              : undefined}
      >
        <div
          role={android.isOn ? "listitem" : undefined}
          class={android.isOn ? "flex flex-col" : "contents"}
        >
          <SettingSwitch
            label={m.adult_content_age_ratings()}
            description={m.adult_content_age_ratings_help()}
            isOn={chosen.countsAgeRatings}
            onToggle={() => {
              content.choose({
                ...chosen,
                countsAgeRatings: !chosen.countsAgeRatings,
              });
            }}
            grouped={isMacos}
            class={plate}
          />
        </div>
      </div>
    </div>
  {/if}
</GroupedGround>
