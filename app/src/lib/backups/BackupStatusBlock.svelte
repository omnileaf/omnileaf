<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { StatusWords, Tone } from "./backup-words.ts";
  import type { ShownJobs } from "./long-job.ts";
  import LongJobProgress from "./LongJobProgress.svelte";
  import type { NotifyOffer } from "./notify-offer.svelte.ts";
  import NotifyWhenDone from "./NotifyWhenDone.svelte";

  let {
    words,
    jobs = [undefined, undefined, undefined],
    fetchedFrom,
    notifyOffer,
    onLineAction,
    onBatterySettings,
  }: {
    words: StatusWords;
    /** What runs long now, in place of where the last backup went. */
    jobs?: ShownJobs;
    /** The control that began a fetch shown here. */
    fetchedFrom?: HTMLElement | null | undefined;
    notifyOffer?: NotifyOffer | undefined;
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

  const headingId = $props.id();
  const firstPlace = $derived(jobs.findIndex((job) => job !== undefined));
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
  {#each jobs as job, place (place)}
    <LongJobProgress
      {job}
      startedFrom={fetchedFrom}
      class={place > firstPlace ? "mbs-sm" : undefined}
    />
  {/each}
  {#if notifyOffer !== undefined}
    <NotifyWhenDone offer={notifyOffer} class={ACTION} />
  {/if}
  {#if words.lineAction !== undefined}
    {const action = $derived(words.lineAction)}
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
