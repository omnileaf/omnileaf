<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import type { LastTap } from "./last-tap.svelte";
  import type {
    Notice,
    NoticeAction,
    NoticeTone,
    ToastHandle,
  } from "./notices";
  import ToastCard, {
    ABOVE_LEAVING_COVER,
    TOAST_ICON_SIZE,
  } from "./ToastCard.svelte";
  import { toastLook } from "./toast-look";

  const ICON_TONES = {
    plain: "text-accent android:text-android-inverse-primary",
    warning: "text-warning-strong",
  } satisfies Record<NoticeTone, string>;

  let {
    notice,
    toast,
    lastTap,
  }: { notice: Notice; toast: ToastHandle; lastTap: LastTap } = $props();

  const platform = currentPlatform();
  const look = toastLook(platform);
  const width = new WindowWidth();

  const isSnackbarWithTwoLines = $derived(
    phoneOf(platform, width.current) === "android" && notice.body !== undefined,
  );
  const action = $derived<NoticeAction | undefined>(
    notice.action && {
      ...notice.action,
      run: () => {
        lastTap.take(() => notice.action?.run());
      },
    },
  );
  const actionUnderWords = $derived(
    (notice.tone === "warning" && look.putsWarningActionUnderWords) ||
      isSnackbarWithTwoLines
      ? action
      : undefined,
  );

  function takeAction(): void {
    toast.dismiss();
    action?.run();
  }
</script>

{#snippet underWords()}
  {#if actionUnderWords !== undefined}
    <Button
      type="button"
      look="inverse"
      class={[look.warningAction, lastTap.isAllowed && ABOVE_LEAVING_COVER]}
      onpointerdown={lastTap.isAllowed ? takeAction : undefined}
      onclick={takeAction}
    >
      {actionUnderWords.label}
    </Button>
  {/if}
{/snippet}

<ToastCard
  tone={notice.tone}
  title={notice.title}
  body={notice.body}
  runsIntoTitle={notice.runsIntoTitle}
  detail={notice.detail}
  action={actionUnderWords === undefined ? action : undefined}
  actions={actionUnderWords === undefined ? undefined : underWords}
  takesLastTap={lastTap.isAllowed}
  onDismiss={toast.dismiss}
>
  {#snippet icon()}
    <notice.icon size={TOAST_ICON_SIZE} class={ICON_TONES[notice.tone]} />
  {/snippet}
</ToastCard>
