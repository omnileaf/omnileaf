<script lang="ts">
  import { ArrowLeft, Bug, ChevronLeft } from "@lucide/svelte";
  import { AlertDialog } from "bits-ui";

  import {
    alertLook,
    CONTENT_DIALOG_PANEL,
    STACKS_CONFIRM_ON_TOP,
    TODAYS_ALERT_LOOK,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import {
    DialogContent,
    DialogTitle,
  } from "#lib/components/ui/dialog/index.ts";
  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    CopyButton,
    type CopyLabels,
  } from "#lib/components/ui/copy-button/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import type { CrashOrigin } from "#lib/ipc/bindings.ts";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import AlwaysSendChoice from "./AlwaysSendChoice.svelte";

  import type { CrashReporting } from "./crash-reporting.svelte";
  import type { PromptLook } from "./look";
  import ReportDetails from "./ReportDetails.svelte";
  import ReportFailures from "./ReportFailures.svelte";
  import { marksActionRow } from "#lib/notices/toast-room.ts";

  let { reporting, look }: { reporting: CrashReporting; look: PromptLook } =
    $props();

  const isWindows = currentPlatform() === "windows";
  const isAndroid = currentPlatform() === "android";
  const isAlert = isWindows || isAndroid;
  const alert = isAlert ? alertLook(currentPlatform()) : TODAYS_ALERT_LOOK;

  const LOOKS = {
    phone:
      "inset-none overflow-auto bg-background block-dvh inline-full max-block-full",
    dialog: isAlert
      ? cn(CONTENT_DIALOG_PANEL, alert.surface, "overflow-auto")
      : "inset-none m-auto overflow-auto rounded-panel border border-dialog-edge bg-dialog p-dialog-inset shadow-dialog block-fit inline-full max-block-dialog-limit max-inline-crash-report",
  } satisfies Record<PromptLook, string>;

  const PHONE_BADGE_ICON_SIZE = 20;
  const DIALOG_BADGE_ICON_SIZE = 18;
  const BACK_ARROW_SIZE = 24;
  const BACK_CHEVRON_SIZE = 22;

  const TITLES = {
    panic: m.crash_report_title_last_time,
    interface: m.crash_report_title_now,
  } satisfies Record<CrashOrigin, () => string>;
  const PHONE_BODIES = {
    panic: m.crash_report_body_last_time,
    interface: m.crash_report_body,
  } satisfies Record<CrashOrigin, () => string>;

  let alwaysSend = $state(false);
  let content: HTMLElement | null = $state(null);

  const asking = $derived(
    reporting.prompt.kind === "asking" ? reporting.prompt : undefined,
  );
  const shown = lastShown(() => asking);

  function startAsking(event: Event): void {
    event.preventDefault();
    alwaysSend = false;
    content?.querySelector<HTMLElement>("[data-prompt-title]")?.focus();
  }

  function send(): Promise<void> {
    return alwaysSend ? reporting.sendAlways() : reporting.sendThisTime();
  }

  function copyLabels(): CopyLabels {
    return {
      copy: m.crash_report_copy(),
      copied: m.crash_report_copied(),
      copiedStatus: m.crash_report_copied_status(),
    };
  }

  function decline(): void {
    void reporting.decline();
  }
</script>

<AlertDialog.Root
  bind:open={
    () => asking !== undefined,
    (open: boolean) => {
      if (!open) {
        decline();
      }
    }
  }
>
  <DialogContent
    bind:ref={content}
    class={["text-foreground fade-motion", LOOKS[look]]}
    overlayClass={isAndroid && look === "phone" ? "" : alert.scrim}
    interactOutsideBehavior="ignore"
    onOpenAutoFocus={startAsking}
  >
    {#if shown.current !== undefined}
      {const offer = $derived(shown.current)}
      {#if look === "phone"}
        <div
          class="flex flex-col ps-safe-start pe-safe-end pbs-safe-top pbe-safe-bottom min-block-full"
        >
          <header class="mbs-sm flex items-center gap-xs ps-sm">
            <Tooltip
              label={m.crash_report_decline()}
              aria-label={m.crash_report_decline()}
              onclick={decline}
            >
              {#snippet child({ props })}
                <Button
                  {...props}
                  look="icon"
                  class="block-touch-target inline-touch-target"
                >
                  <ArrowLeft
                    size={BACK_ARROW_SIZE}
                    class="hidden rtl:-scale-x-100 android:block"
                  />
                  <ChevronLeft
                    size={BACK_CHEVRON_SIZE}
                    class="rtl:-scale-x-100 android:hidden"
                  />
                </Button>
              {/snippet}
            </Tooltip>
            <span class="text-callout font-semibold">{m.app_name()}</span>
          </header>
          <div
            class="flex flex-col items-start gap-dialog-gap px-crash-screen-inset pbs-crash-screen-top pbe-xl"
          >
            <div class="flex flex-wrap items-center gap-md self-stretch">
              <span
                aria-hidden="true"
                data-prompt-badge
                class="flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent block-crash-screen-badge inline-crash-screen-badge"
              >
                <Bug size={PHONE_BADGE_ICON_SIZE} />
              </span>
              <DialogTitle
                level={1}
                tabindex={-1}
                data-prompt-title
                class="grow text-crash-screen-title font-bold tracking-tight wrap-break-word inline-min max-inline-full"
              >
                {m.crash_report_title_now()}
              </DialogTitle>
            </div>
            <AlertDialog.Description class="text-crash-screen-body text-muted">
              {PHONE_BODIES[offer.origin]()}
            </AlertDialog.Description>
            <ReportDetails details={offer.details} />
            <AlwaysSendChoice bind:checked={alwaysSend} {look} />
            <div class="mbs-sm flex flex-col gap-sm self-stretch">
              <Button
                type="button"
                look="crash-phone-primary"
                onClickPromise={send}
              >
                {m.crash_report_send_phone()}
              </Button>
              <CopyButton
                copying={reporting.copying}
                look="crash-phone-secondary"
                labels={copyLabels()}
              />
            </div>
            <ReportFailures {reporting} />
          </div>
        </div>
      {:else}
        <div class="flex flex-col gap-dialog-gap android:gap-lg">
          <div class="flex items-center gap-md">
            <span
              aria-hidden="true"
              data-prompt-badge
              class={cn(
                "flex shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent block-dialog-badge inline-dialog-badge",
                alert.badge,
              )}
            >
              <Bug size={DIALOG_BADGE_ICON_SIZE} />
            </span>
            <DialogTitle
              tabindex={-1}
              data-prompt-title
              class={cn(
                "text-dialog-title font-bold",
                alert.title,
                "android:pbe-none",
              )}
            >
              {TITLES[offer.origin]()}
            </DialogTitle>
          </div>
          <AlertDialog.Description
            class="-mbs-xs text-dialog-body text-muted android:mbs-none android:text-native-row-subtitle"
          >
            {m.crash_report_body()}
          </AlertDialog.Description>
          <ReportDetails details={offer.details} />
          <AlwaysSendChoice bind:checked={alwaysSend} {look} />
          {#if isWindows}
            <div
              {@attach marksActionRow}
              class={cn(
                "order-last -mbe-xl grid grid-cols-1 medium:grid-cols-3",
                alert.actions,
                "mbs-none",
              )}
            >
              <Button type="button" look="dialog-primary" onClickPromise={send}>
                {m.crash_report_send()}
              </Button>
              <CopyButton
                copying={reporting.copying}
                look="dialog-secondary"
                labels={copyLabels()}
              />
              <Button type="button" look="dialog-secondary" onclick={decline}>
                {m.crash_report_decline()}
              </Button>
            </div>
          {:else}
            <div
              {@attach marksActionRow}
              class={[
                "mbs-xs flex flex-wrap items-center justify-end gap-sm",
                STACKS_CONFIRM_ON_TOP,
              ]}
            >
              <CopyButton
                copying={reporting.copying}
                {...isAndroid
                  ? alert.buttons.cancel
                  : { look: "crash-dialog-copy" as const }}
                class={cn(alert.cancel, "me-auto")}
                labels={copyLabels()}
              />
              <Button
                type="button"
                {...isAndroid
                  ? alert.buttons.cancel
                  : { look: "dialog-secondary" as const }}
                class={alert.cancel}
                onclick={decline}
              >
                {m.crash_report_decline()}
              </Button>
              <Button
                type="button"
                {...isAndroid
                  ? alert.buttons.confirm
                  : { look: "dialog-primary" as const }}
                class={alert.confirm}
                onClickPromise={send}
              >
                {m.crash_report_send()}
              </Button>
            </div>
          {/if}
          <ReportFailures {reporting} />
        </div>
      {/if}
    {/if}
  </DialogContent>
</AlertDialog.Root>
