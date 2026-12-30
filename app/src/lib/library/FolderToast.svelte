<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { toastLook } from "#lib/notices/toast-look.ts";
  import ToastCard, { TOAST_ICON_SIZE } from "#lib/notices/ToastCard.svelte";
  import { currentPlatform } from "#lib/page/platform.ts";

  import type { MissingFolderCardContent } from "./missing-folder-card.ts";

  const SECONDARY =
    "rounded-full border border-warning-action-edge px-lg text-label font-medium min-block-touch-target android:medium:font-semibold desktop:rounded-toast-action desktop:px-sm desktop:text-caption desktop:block-xl desktop:min-block-xl";

  let {
    noticeId,
    content,
    onDismiss,
  }: {
    noticeId: string;
    content: MissingFolderCardContent;
    onDismiss: () => void;
  } = $props();

  const platform = currentPlatform();
  const look = toastLook(platform);
  const mainAction =
    platform === "windows"
      ? ({ variant: "secondary" } as const)
      : ({ look: "inverse", class: look.warningAction } as const);
  const otherAction =
    platform === "windows"
      ? ({ variant: "secondary" } as const)
      : ({ look: "tinted", class: [SECONDARY, look.action] } as const);
</script>

<ToastCard
  folderNoticeId={noticeId}
  tone="warning"
  title={content.title}
  body={content.body}
  {onDismiss}
>
  {#snippet icon()}
    <TriangleAlert size={TOAST_ICON_SIZE} class="text-warning-strong" />
  {/snippet}
  {#snippet actions()}
    {#each content.actions as action, index (index)}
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
