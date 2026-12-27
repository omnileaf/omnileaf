<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { StatusWords, Tone } from "./backup-words.ts";
  import type { LongJob } from "./long-job.ts";
  import LongJobProgress from "./LongJobProgress.svelte";

  let {
    words,
    jobs = [],
    fetchedFrom,
    onLineAction,
    onBatterySettings,
  }: {
    words: StatusWords;
    /** What runs long now, in place of where the last backup went, each kind of work in a place it keeps. */
    jobs?: readonly (LongJob | undefined)[];
    /** The control that began a fetch shown here. */
    fetchedFrom?: HTMLElement | null | undefined;
    onLineAction: () => void;
    onBatterySettings: () => void;
  } = $props();

  const TONES = {
    plain: "text-muted",
    warning: "text-warning-text",
    danger: "text-danger",
  } satisfies Record<Tone, string>;
  const VALUE_TONES = { ...TONES, plain: "text-foreground" };
  const LINE = "text-native-row-subtitle";
  const ACTION = "-ms-md self-start px-md";

  const JOB_PLACES = [0, 1];
  const headingId = $props.id();
  const isCancellable = $derived(jobs.some((job) => job?.cancel !== undefined));
</script>

<section
  data-backup-status
  aria-labelledby={headingId}
  class={[
    "relative flex flex-col gap-2xs px-lg pbs-sm",
    isCancellable ? "pbe-sm" : "pbe-lg",
  ]}
>
  <h2
    id={headingId}
    class="text-native-group-footer/native-group-footer tracking-native-group-footer text-muted"
  >
    {m.backups_last_backup()}
  </h2>
  <p
    class={[
      "text-native-large-title/native-large-title font-native-large-title tracking-native-large-title",
      VALUE_TONES[words.valueTone],
    ]}
  >
    {words.value}
  </p>
  {#if jobs.every((job) => job === undefined)}
    <p class={[LINE, TONES[words.lineTone]]}>{words.line}</p>
  {/if}
  {#each JOB_PLACES as place (place)}
    <LongJobProgress
      job={jobs[place]}
      startedFrom={fetchedFrom}
      class={place === 0 || jobs[0] === undefined ? undefined : "mbs-sm"}
    />
  {/each}
  {#if words.lineAction !== undefined}
    {@const action = words.lineAction}
    <Button type="button" variant="plain" class={ACTION} onclick={onLineAction}>
      {action === "chooseFolderAgain"
        ? m.backups_choose_folder_again()
        : m.backups_choose_folder()}
    </Button>
  {/if}
  {#if words.isLate}
    <p class={[LINE, "mbs-sm text-muted"]}>{m.backups_late()}</p>
    <Button
      type="button"
      variant="plain"
      class={ACTION}
      onclick={onBatterySettings}
    >
      {m.backups_battery_settings()}
    </Button>
  {/if}
  {#if words.leftOut !== undefined}
    <p class={[LINE, "mbs-sm text-muted"]}>{words.leftOut}</p>
  {/if}
</section>
