<script lang="ts">
  import type { BackupWork } from "#lib/ipc/bindings.ts";

  import { longJob } from "./long-job.ts";
  import { LongWorks } from "./long-works.svelte.ts";
  import LongJobProgress from "./LongJobProgress.svelte";

  let {
    underWay,
    line = "words",
    isStarterOff = false,
    hasOther = true,
    onCancel = () => undefined,
  }: {
    underWay: readonly BackupWork[];
    line?: "words" | "space" | "none";
    isStarterOff?: boolean;
    hasOther?: boolean;
    onCancel?: (id: number) => void;
  } = $props();

  const long = new LongWorks({
    get underWay() {
      return underWay;
    },
  });
  const work = $derived(long.shown[0]);
  let starter = $state<HTMLElement | null>(null);
</script>

<button type="button">Before</button>
<button type="button" bind:this={starter} disabled={isStarterOff}>Start</button>
{#if hasOther}
  <button type="button">Other</button>
{/if}
<LongJobProgress
  job={work && longJob(work, onCancel)}
  {line}
  startedFrom={starter}
/>
