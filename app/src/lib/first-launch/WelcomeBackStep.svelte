<script lang="ts">
  import { RotateCcwClock } from "@lucide/svelte";

  import type { LongJob } from "#lib/backups/long-job.ts";
  import LongJobProgress from "#lib/backups/LongJobProgress.svelte";
  import {
    ROW_FOCUS_RING,
    ROW_SUBTITLE_MUTED_TYPE,
    ROW_TITLE_TYPE,
  } from "#lib/components/ui/item/looks.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import { phoneOrTablet } from "#lib/page/this-device.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import {
    DISABLED_ICON,
    DISABLED_ROW,
  } from "#lib/settings/setting-row-look.ts";

  import StepBadge from "./StepBadge.svelte";
  import StepButton from "./StepButton.svelte";
  import StepFrame from "./StepFrame.svelte";
  import StepHeader from "./StepHeader.svelte";

  let {
    isChoosing,
    job,
    onBack,
    onRestoreFile,
    onStartFresh,
  }: {
    isChoosing: boolean;
    /** Getting the backup chosen, once it runs long. */
    job?: LongJob | undefined;
    onBack: () => void;
    onRestoreFile: () => void;
    onStartFresh: () => void;
  } = $props();

  const LEAD_SIZE = 24;
  const ROW =
    "flex inline-full items-center gap-lg px-lg py-sm text-start min-block-native-row-two";

  let restoreButton = $state<HTMLElement | null>(null);

  function restoreFile(): void {
    if (!isChoosing) {
      onRestoreFile();
    }
  }
</script>

{#snippet words(
  icon: IconName,
  title: string,
  line: string,
  state?: "busy" | "off",
)}
  {#if state === "busy"}
    <Spinner size={LEAD_SIZE} class="shrink-0" />
  {:else}
    <Icon
      name={icon}
      size={LEAD_SIZE}
      class={["shrink-0 text-muted", state === "off" && DISABLED_ICON]}
    />
  {/if}
  <span
    class={[
      "flex flex-1 flex-col min-inline-none",
      state === "off" && DISABLED_ROW,
    ]}
  >
    <span class={ROW_TITLE_TYPE}>{title}</span>
    <span data-row-line class={ROW_SUBTITLE_MUTED_TYPE}>{line}</span>
  </span>
{/snippet}

<StepFrame step="welcome-back" {onBack}>
  <StepHeader>
    {#snippet badge()}
      <StepBadge icon={RotateCcwClock} androidIcon="history" />
    {/snippet}
    {m.first_launch_back_title()}
    {#snippet lead()}
      {m.first_launch_back_body()}
    {/snippet}
  </StepHeader>
  <ul
    class="flex flex-col overflow-hidden rounded-card inset-ring inset-ring-border"
  >
    <li>
      <button type="button" disabled class={ROW}>
        {@render words(
          "refresh-ccw",
          m.first_launch_back_sync(),
          m.first_launch_back_sync_later(),
          "off",
        )}
      </button>
    </li>
    <li class="relative rule-above">
      <button
        bind:this={restoreButton}
        type="button"
        aria-busy={isChoosing || undefined}
        aria-disabled={isChoosing || undefined}
        class={[
          ROW,
          ROW_FOCUS_RING,
          "transition-control hover:bg-hover active:bg-pressed",
        ]}
        onclick={restoreFile}
      >
        {@render words(
          "archive-restore",
          m.first_launch_back_restore(),
          job?.words ??
            phoneOrTablet(
              m.first_launch_back_restore_from,
              m.first_launch_back_restore_from_tablet,
            ),
          isChoosing ? "busy" : undefined,
        )}
      </button>
      <LongJobProgress
        {job}
        line="none"
        startedFrom={restoreButton}
        class="ms-native-row pe-xl pbe-sm"
      />
    </li>
  </ul>
  {#snippet actions()}
    <StepButton kind="quiet" onclick={onStartFresh}>
      {m.first_launch_start_fresh()}
    </StepButton>
  {/snippet}
</StepFrame>
