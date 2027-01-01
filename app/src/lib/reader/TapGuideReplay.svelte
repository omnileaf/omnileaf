<script lang="ts">
  import { CircleCheck } from "@lucide/svelte";
  import type { ComponentProps } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { getNotices } from "#lib/notices/notices.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { LINUX_SETTING_NAME, ROW } from "#lib/settings/setting-row-look.ts";
  import SettingActionRow from "#lib/settings/SettingActionRow.svelte";

  import { readerHints } from "./reader-hints.svelte.ts";

  let {
    class: className,
    ...look
  }: Pick<ComponentProps<typeof SettingActionRow>, "bleeds" | "labelClass"> & {
    class?: ClassValue;
  } = $props();

  const hints = readerHints();
  const notices = getNotices();
  const nameId = $props.id();
  const showId = `${nameId}-show`;

  function replay(): void {
    hints.armReplay();
    notices.show({
      tone: "plain",
      icon: CircleCheck,
      title: m.reading_guide_again_done(),
    });
  }
</script>

{#if currentPlatform() === "linux"}
  <div data-setting-row class={cn(ROW, className)}>
    <span id={nameId} class={["flex-1", LINUX_SETTING_NAME]}>
      {m.reading_guide_again()}
    </span>
    <Button
      type="button"
      look="outline"
      id={showId}
      aria-labelledby="{showId} {nameId}"
      class="shrink-0 px-md text-small min-block-pointer-button"
      onclick={replay}
    >
      {m.reading_guide_show()}
    </Button>
  </div>
{:else}
  <SettingActionRow
    {...look}
    class={className ?? ""}
    label={m.reading_guide_again()}
    onPress={replay}
  />
{/if}
