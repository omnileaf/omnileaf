<script lang="ts">
  import { untrack } from "svelte";
  import { tabbable } from "tabbable";
  import type { ClassValue } from "svelte/elements";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { hasActions, type LongJob } from "./long-job.ts";
  import NotifyWhenDone from "./NotifyWhenDone.svelte";

  let {
    job,
    line = "words",
    startedFrom,
    class: className,
  }: {
    job: LongJob | undefined;
    /** Whether the work's words show over the bar, only their space does, or neither, when something beside the bar says them. */
    line?: "words" | "space" | "none";
    /** The control that began the work, which takes the focus a button of the work held when it goes away, or while it is off what is nearest to it. */
    startedFrom?: HTMLElement | null | undefined;
    class?: ClassValue | undefined;
  } = $props();

  let actions = $state<HTMLElement | null>(null);
  let cancelButton = $state<HTMLElement | null>(null);
  let notifyButton = $state<HTMLElement | null>(null);
  const isCancellable = $derived(job?.cancel !== undefined);
  const offersNotice = $derived(job?.notify?.isShown === true);

  /** The control itself, or while it is off the next one on its page that can take the focus, or else the last one before it. */
  function takingFocusNear(control: HTMLElement): HTMLElement | undefined {
    const page = control.closest("main") ?? document.body;
    const inReach = tabbable(page).filter((other) => !actions?.contains(other));
    const isBefore = (other: Node): boolean =>
      (control.compareDocumentPosition(other) &
        Node.DOCUMENT_POSITION_PRECEDING) !==
      0;
    return (inReach.find((other) => !isBefore(other)) ?? inReach.at(-1)) as
      HTMLElement | undefined;
  }

  function passFocusOn(button: HTMLElement | null): void {
    if (startedFrom && button?.contains(document.activeElement)) {
      takingFocusNear(startedFrom)?.focus({ preventScroll: true });
    }
  }

  $effect.pre(() => {
    if (!isCancellable) {
      untrack(() => {
        passFocusOn(cancelButton);
      });
    }
  });
  $effect.pre(() => {
    if (!offersNotice) {
      untrack(() => {
        passFocusOn(notifyButton);
      });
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
    {#if hasActions(job)}
      <div bind:this={actions} class="-ms-md flex flex-wrap gap-x-sm">
        {#if job.cancel !== undefined}
          <Button
            bind:ref={cancelButton}
            type="button"
            variant="plain"
            class="px-md"
            onclick={job.cancel}
          >
            {m.library_cancel()}
          </Button>
        {/if}
        {#if job.notify !== undefined}
          <NotifyWhenDone
            bind:ref={notifyButton}
            offer={job.notify}
            class="px-md"
          />
        {/if}
      </div>
    {/if}
  {/if}
</div>
