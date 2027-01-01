<script lang="ts">
  import { TriangleAlert, X } from "@lucide/svelte";

  import { m } from "#lib/paraglide/messages.js";

  import type { MissingFolderCardContent } from "./missing-folder-card.ts";
  import { NATIVE_ALERT_ROW } from "./native-alert-row.ts";

  const ICON_SIZE = 22;
  const DISMISS_ICON_SIZE = 17;

  let {
    content,
    isAnnounced = true,
    class: className = "mbs-xs mbe-sm",
    onDismiss,
  }: {
    content: MissingFolderCardContent;
    isAnnounced?: boolean;
    class?: string;
    onDismiss?: (() => void) | undefined;
  } = $props();

  const titleId = $props.id();
  const besideDismiss = $derived(onDismiss === undefined ? undefined : "pe-xl");
</script>

<div
  role={isAnnounced ? "status" : "group"}
  data-slot="missing-folder-card"
  aria-labelledby={titleId}
  class={[
    "relative grid grid-cols-alert gap-x-native-row-gap gap-y-2xs rounded-native-group bg-warning-soft px-native-row-start pbs-native-alert-block font-ui wrap-anywhere text-on-warning",
    className,
  ]}
>
  <TriangleAlert
    size={ICON_SIZE}
    class="row-span-2 text-native-row-title/native-row-title block-lh"
    aria-hidden="true"
  />
  <p
    id={titleId}
    class={[
      "col-start-2 text-native-row-title/native-row-title font-semibold tracking-native-row-title",
      besideDismiss,
    ]}
  >
    {content.title}
  </p>
  <p
    class={[
      "col-start-2 text-native-row-subtitle tracking-native-row-subtitle",
      besideDismiss,
    ]}
  >
    {content.body}
  </p>
  <div class="col-span-full -mx-native-row-start mbs-md flex flex-col">
    {#each content.actions as action, index (index)}
      <button
        type="button"
        class={NATIVE_ALERT_ROW}
        aria-label={action.name}
        onclick={action.run}
      >
        {action.label}
      </button>
    {/each}
  </div>
  {#if onDismiss !== undefined}
    <button
      type="button"
      aria-label={m.notice_dismiss()}
      class="native-target absolute inset-e-native-alert-dismiss-inset inset-bs-native-alert-dismiss-inset flex items-center justify-center rounded-full block-native-button inline-native-button focus-visible:focus-ring active:bg-native-row-pressed"
      onclick={onDismiss}
    >
      <X size={DISMISS_ICON_SIZE} aria-hidden="true" />
    </button>
  {/if}
</div>
