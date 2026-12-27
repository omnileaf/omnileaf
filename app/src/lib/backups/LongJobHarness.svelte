<script lang="ts">
  import type { BackupWork } from "#lib/ipc/bindings.ts";

  import { longJob } from "./long-job.ts";
  import { LongWorks } from "./long-works.svelte.ts";
  import LongJobProgress from "./LongJobProgress.svelte";

  let {
    underWay,
    line = "words",
    onCancel = () => undefined,
  }: {
    underWay: readonly BackupWork[];
    line?: "words" | "space" | "none";
    onCancel?: (id: number) => void;
  } = $props();

  const long = new LongWorks({
    get underWay() {
      return underWay;
    },
  });
  const work = $derived(long.shown[0]);
</script>

<LongJobProgress job={work && longJob(work, onCancel)} {line} />
