<script lang="ts">
  import { untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { LongJob } from "./long-job.ts";

  let {
    job,
    line = "words",
    startedFrom,
    class: className,
  }: {
    job: LongJob | undefined;
    /** Whether the work's words show over the bar, only their space does, or neither, when something beside the bar says them. */
    line?: "words" | "space" | "none";
    /** The control that began the work, which takes the focus Cancel held when it goes away. */
    startedFrom?: HTMLElement | null | undefined;
    class?: ClassValue | undefined;
  } = $props();

  let cancelButton = $state<HTMLElement | null>(null);
  const isCancellable = $derived(job?.cancel !== undefined);

  function passFocusOn(): void {
    if (cancelButton?.contains(document.activeElement) === true) {
      startedFrom?.focus({ preventScroll: true });
    }
  }

  $effect.pre(() => {
    if (!isCancellable) {
      untrack(passFocusOn);
    }
  });
</script>

<div
  data-long-job={job === undefined ? undefined : ""}
  class={job === undefined
    ? "sr-only"
    : ["flex flex-col gap-sm min-inline-none", className]}
>
  <p
    role="status"
    class={line === "none"
      ? "sr-only"
      : "text-native-row-subtitle text-muted min-block-lh"}
  >
    {#if job !== undefined}
      <span class={line === "words" ? undefined : "sr-only"}>{job.words}</span>
    {/if}
  </p>
  {#if job !== undefined}
    <Progress aria-label={job.name} value={job.percent ?? null} track="split" />
    {#if job.cancel !== undefined}
      <div class="-ms-md flex flex-wrap gap-x-sm">
        <Button
          bind:ref={cancelButton}
          type="button"
          variant="plain"
          class="px-md"
          onclick={job.cancel}
        >
          {m.library_cancel()}
        </Button>
      </div>
    {/if}
  {/if}
</div>
