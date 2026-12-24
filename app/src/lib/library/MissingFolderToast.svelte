<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import type { MissingFolder } from "#lib/ipc/bindings.ts";
  import type { ToastHandle } from "#lib/notices/notices.ts";
  import { toastLook } from "#lib/notices/toast-look.ts";
  import ToastCard, { TOAST_ICON_SIZE } from "#lib/notices/ToastCard.svelte";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import { standInMissingFolder } from "#lib/screenshot-mode/stand-ins.ts";

  import { AndroidPhone } from "./android-phone.svelte.ts";
  import { missingFolderCardOf } from "./missing-folder-card.ts";
  import type { MissingFolderActions } from "./missing-folder-notices.ts";
  import { remedyOf, wordingOf } from "./missing-folder-wording.ts";

  const SECONDARY =
    "rounded-full border border-warning-action-edge px-lg text-label font-medium min-block-touch-target android:medium:font-semibold desktop:rounded-toast-action desktop:px-sm desktop:text-caption desktop:block-xl desktop:min-block-xl";

  let {
    missing,
    isStillFailing,
    toast,
    handlers,
  }: {
    missing: MissingFolder;
    isStillFailing: boolean;
    toast: ToastHandle;
    handlers: MissingFolderActions;
  } = $props();

  const platform = currentPlatform();
  const android = new AndroidPhone();
  const screenshotMode = getScreenshotMode();
  const look = toastLook(platform);
  const mainAction =
    platform === "windows"
      ? ({ variant: "secondary" } as const)
      : ({ look: "inverse", class: look.warningAction } as const);
  const otherAction =
    platform === "windows"
      ? ({ variant: "secondary" } as const)
      : ({ look: "tinted", class: [SECONDARY, look.action] } as const);

  const shown = $derived(
    screenshotMode.isOn ? standInMissingFolder(missing) : missing,
  );
  const card = $derived(
    missingFolderCardOf({
      missing,
      shown,
      isStillFailing,
      handlers,
      platform,
      isAndroidPhone: android.isOn,
    }),
  );
  const wording = $derived(
    remedyOf(missing) === "showFolder"
      ? card
      : wordingOf(shown, isStillFailing, android.isOn),
  );
</script>

<ToastCard
  folderNoticeId={missing.folder.id}
  tone="warning"
  title={wording.title}
  body={wording.body}
  onDismiss={toast.dismiss}
>
  {#snippet icon()}
    <TriangleAlert size={TOAST_ICON_SIZE} class="text-warning-strong" />
  {/snippet}
  {#snippet actions()}
    {#each card.actions as action, index (index)}
      <Button
        type="button"
        {...index === 0 ? mainAction : otherAction}
        aria-label={action.name}
        onclick={action.run}
      >
        {action.label}
      </Button>
    {/each}
  {/snippet}
</ToastCard>
