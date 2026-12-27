<script lang="ts">
  import { Progress } from "#lib/components/ui/progress/index.ts";
  import Spinner from "#lib/components/ui/spinner/spinner.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import { AndroidPhone } from "./android-phone.svelte.ts";
  import type { CountingLook } from "./counting-look";
  import type { FolderOutcome } from "./followed-add.svelte";
  import type { RescanStatus } from "./rescans.svelte";
  import { readSoFar, scanFill } from "./scan-count.svelte";
  import type { ScanStep } from "./scan-step";

  const SMALL_SPINNER_SIZE = 12;
  const LIST_SPINNER_SIZE = 16;
  const NOTHING_FOUND_YET: ScanStep = { kind: "finding", found: 0 };

  let {
    outcome,
    folder,
    look = "words",
    inList = false,
    place,
  }: {
    outcome: FolderOutcome | RescanStatus | { readonly kind: "queued" };
    folder: string;
    look?: CountingLook;
    inList?: boolean;
    place?: string | undefined;
  } = $props();

  const android = new AndroidPhone();
  const step = $derived(
    outcome.kind === "finding" || outcome.kind === "reading"
      ? outcome
      : NOTHING_FOUND_YET,
  );

  const label = $derived.by(() => {
    if (outcome.kind === "queued") {
      return m.library_folder_waiting_to_count();
    }
    const read = readSoFar(step);
    if (read !== undefined) {
      return m.library_scan_progress(read);
    }
    return step.kind === "finding" && step.found !== null && step.found > 0
      ? m.library_folder_counting_so_far({ found: step.found })
      : m.library_folder_counting();
  });
</script>

{#snippet spinner()}
  <span
    role={android.isOn ? "progressbar" : undefined}
    aria-label={android.isOn
      ? m.library_folder_counting_name({ name: folder })
      : undefined}
    class={[
      android.isOn ? "flex shrink-0" : "contents",
      look === "words-and-bar" && "android:max-medium:hidden",
    ]}
  >
    <Spinner
      size={inList ? LIST_SPINNER_SIZE : SMALL_SPINNER_SIZE}
      class="shrink-0"
    />
  </span>
{/snippet}

<span
  data-report-capture-changing
  class={[
    "flex",
    place === undefined ? "items-center" : "items-start",
    inList ? "gap-sm" : "gap-xs text-foreground",
  ]}
>
  {#if outcome.kind !== "queued"}
    {#if place === undefined}
      {@render spinner()}
    {:else}
      <span class="flex shrink-0 items-center block-lh">
        {@render spinner()}
      </span>
    {/if}
  {/if}
  <span class="min-inline-none">
    {place === undefined
      ? label
      : m.settings_summary_pair({ first: label, second: place })}
  </span>
</span>
{#if look === "words-and-bar" && outcome.kind !== "queued"}
  <Progress
    aria-hidden="true"
    {...scanFill(step)}
    track={inList ? "split" : undefined}
    class="mbs-xs block-progress-thin android:max-medium:me-native-button android:max-medium:mbs-sm"
  />
{/if}
