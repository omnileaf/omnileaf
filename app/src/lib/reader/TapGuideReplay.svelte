<script lang="ts">
  import { CircleCheck } from "@lucide/svelte";
  import type { ComponentProps } from "svelte";

  import { getNotices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import SettingActionRow from "#lib/settings/SettingActionRow.svelte";

  import { readerHints } from "./reader-hints.svelte.ts";

  let look: Pick<
    ComponentProps<typeof SettingActionRow>,
    "bleeds" | "class" | "labelClass"
  > = $props();

  const hints = readerHints();
  const notices = getNotices();
</script>

<SettingActionRow
  {...look}
  label={m.reading_guide_again()}
  onPress={() => {
    hints.armReplay();
    notices.show({
      tone: "plain",
      icon: CircleCheck,
      title: m.reading_guide_again_done(),
    });
  }}
/>
