<script lang="ts">
  import {
    getOpensOnSetting,
    OPENING_PLACES,
    type OpeningPlace,
  } from "#lib/general/opens-on.svelte.ts";
  import ChoiceList from "#lib/settings/ChoiceList.svelte";
  import GroupedGround from "#lib/settings/GroupedGround.svelte";
  import SectionHeading from "#lib/settings/SectionHeading.svelte";
  import { m } from "#lib/paraglide/messages.js";

  const opensOn = getOpensOnSetting();
  const PLACE_LABELS = {
    library: m.general_opens_library(),
    history: m.general_opens_history(),
    lastBook: m.general_opens_last_book(),
  } satisfies Record<OpeningPlace, string>;
</script>

<GroupedGround>
  <SectionHeading
    title={m.general_opens_on()}
    parent={{ route: "/(app)/settings/general", title: m.general_title() }}
  />
  <div class="mbs-pane-gap flex flex-col gap-sm ios:max-medium:mbs-sm">
    <ChoiceList
      options={OPENING_PLACES}
      labels={PLACE_LABELS}
      hints={{ lastBook: m.general_opens_last_book_hint() }}
      chosen={opensOn.choice}
      onChoose={(choice: OpeningPlace) => {
        opensOn.choose(choice);
      }}
      label={m.general_opens_on()}
    />
  </div>
</GroupedGround>
