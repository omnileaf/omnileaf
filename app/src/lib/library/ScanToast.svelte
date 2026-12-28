<script lang="ts">
  import { untrack } from "svelte";

  import { CircleCheck } from "@lucide/svelte";

  import { Progress } from "#lib/components/ui/progress/index.ts";
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import type { FolderScan } from "#lib/ipc/bindings.ts";
  import { NOTICE_WINDOW_MS, type ToastHandle } from "#lib/notices/notices.ts";
  import ToastCard, { TOAST_ICON_SIZE } from "#lib/notices/ToastCard.svelte";
  import { m } from "#lib/paraglide/messages.js";

  import type { FolderOrderOffer } from "./folder-order-offers.ts";
  import type { ScanCard } from "./scan-cards.svelte";
  import { scanCount, scanFill } from "./scan-count.svelte";
  import type { ScanOrder } from "./scan-order.ts";
  import type { ScanStep } from "./scan-step";
  import { addedTitle, addsBooks } from "./scan-wording";

  let {
    adding,
    toast,
    folderName,
    problemsIn,
    onShow,
    order,
  }: {
    adding: ScanCard;
    toast: ToastHandle;
    folderName: (scan: FolderScan) => string;
    problemsIn: (scan: FolderScan) => string | undefined;
    onShow: (() => void) | undefined;
    order?: ScanOrder | undefined;
  } = $props();

  interface ProgressSize {
    readonly height: number;
    readonly titleLines: number;
  }

  const NOT_STARTED: ScanStep = { kind: "finding", found: 0 };

  const id = $props.id();
  const titleId = `${id}-title`;
  const countId = `${id}-count`;

  const { kind: firstKind } = untrack(() => adding.outcome);
  const showedProgress = firstKind === "finding" || firstKind === "reading";

  let hasSettled = $state(false);
  let asked: FolderOrderOffer | undefined = $state.raw();
  let frame: HTMLElement | undefined = $state();
  let progressSize: ProgressSize = $state.raw({ height: 0, titleLines: 1 });

  let lastStep: ScanStep = NOT_STARTED;
  const step: ScanStep = $derived.by(() => {
    const { outcome } = adding;
    if (outcome.kind === "finding" || outcome.kind === "reading") {
      lastStep = outcome;
    }
    return lastStep;
  });
  const count = scanCount(() => step);
  const shownScan: FolderScan | undefined = $derived(
    adding.outcome.kind === "scanned" ? adding.outcome.scan : undefined,
  );
  const offer = $derived(order?.offer());

  function sizeOfProgress(): ProgressSize {
    const title = frame?.querySelector("p");
    if (frame === undefined || title === null || title === undefined) {
      return progressSize;
    }
    const line = Number.parseFloat(getComputedStyle(title).lineHeight);
    return {
      height: frame.getBoundingClientRect().height,
      titleLines: Math.max(1, Math.round(title.offsetHeight / line)),
    };
  }

  function settle(scan: FolderScan): void {
    if (addsBooks(scan)) {
      toast.lapse(NOTICE_WINDOW_MS);
    } else {
      toast.dismiss();
    }
  }

  $effect.pre(() => {
    if (
      hasSettled ||
      shownScan === undefined ||
      (showedProgress && order?.isAwaited() === true)
    ) {
      return;
    }
    hasSettled = true;
    if (showedProgress && order !== undefined && offer !== undefined) {
      progressSize = sizeOfProgress();
      asked = offer;
      order.onOffered(offer);
    } else {
      settle(shownScan);
    }
  });

  $effect(() => {
    const { outcome } = adding;
    if (asked !== undefined) {
      if (offer === undefined) {
        toast.dismiss();
      }
    } else if (outcome.kind === "scanned") {
      return;
    } else if (
      hasSettled ||
      outcome.kind === "idle" ||
      outcome.kind === "adding"
    ) {
      toast.dismiss();
    }
  });
</script>

{#if asked !== undefined}
  {#if order !== undefined}
    {const answered = $derived(asked)}
    {const name = $derived(order.nameOf(answered))}
    <div
      class="grid grid-cols-1"
      style:min-block-size={`${String(progressSize.height)}px`}
    >
      <ToastCard
        tone="plain"
        title={m.folder_order_offer_short({ name })}
        titleLines={progressSize.titleLines}
        action={{
          label: m.folder_order_choose(),
          spokenLabel: m.folder_order_offer_action({ name }),
          run: () => {
            order.onChoose(answered);
          },
        }}
        dismissal={{
          label: m.folder_order_skip_action({ name }),
          run: () => {
            order.onSkip(answered);
          },
        }}
        onDismiss={toast.dismiss}
      />
    </div>
  {/if}
{:else if hasSettled && shownScan !== undefined}
  <ToastCard
    tone="plain"
    title={addedTitle(shownScan, folderName(shownScan))}
    body={problemsIn(shownScan)}
    action={onShow === undefined
      ? undefined
      : { label: m.library_scan_show(), run: onShow }}
    onDismiss={toast.dismiss}
  >
    {#snippet icon()}
      <CircleCheck
        size={TOAST_ICON_SIZE}
        class="text-accent android:text-android-inverse-primary"
      />
    {/snippet}
  </ToastCard>
{:else if !hasSettled}
  <div bind:this={frame} class="grid grid-cols-1">
    <ToastCard tone="plain" title={findingTitle} onDismiss={toast.dismiss}>
      {#snippet icon()}
        <Spinner
          size={TOAST_ICON_SIZE}
          class="text-accent android:text-android-inverse-primary"
        />
      {/snippet}
      <Progress
        aria-labelledby={titleId}
        aria-describedby={count.label === undefined ? undefined : countId}
        {...scanFill(step)}
        class="mbs-xs block-progress-compact"
      />
    </ToastCard>
  </div>
{/if}

{#snippet findingTitle()}
  <span id={titleId}>{m.library_scan_finding()}</span>
  {#if count.label !== undefined}
    <span aria-hidden="true">·</span>
    <span aria-hidden="true" id={countId} class="tabular-nums">
      {count.label}
    </span>
  {/if}
{/snippet}
