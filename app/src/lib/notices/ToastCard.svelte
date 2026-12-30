<script lang="ts" module>
  export const TOAST_ICON_SIZE = 20;
  /** The toaster lays a cover over a notice on its way out, so nothing on it takes a tap. */
  export const ABOVE_LEAVING_COVER = "relative z-1";
</script>

<script lang="ts">
  import { X } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Kbd } from "#lib/components/ui/kbd/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { InfoBarSeverity } from "./info-bar-severity";
  import type { NoticeAction, NoticeTone } from "./notices";
  import { titleAndBody } from "./title-and-body";
  import { putsActionUnderCrowdedWords } from "./toast-layout";
  import { SNACKBAR, toastLook } from "./toast-look";
  import { getSnackbarRoom, tellsBarsOfItsHeight } from "./toast-room";
  import WindowsInfoBar from "./WindowsInfoBar.svelte";

  const DISMISS_ICON_SIZE = 16;
  const LINES_UNDER_TITLE = 2;
  const LINES_WITH_ROOM_FOR_ACTION = 4;

  const TONES = {
    plain:
      "rounded-toast border-border bg-card text-foreground android:medium:border-transparent android:medium:bg-foreground android:medium:text-background",
    warning:
      "rounded-warning-toast border-warning-edge bg-warning-soft text-on-warning",
  } satisfies Record<NoticeTone, string>;

  const BODY_TONES = {
    plain: "text-muted android:medium:text-snackbar-muted",
    warning: "text-on-warning",
  } satisfies Record<NoticeTone, string>;

  const SEVERITIES = {
    plain: "informational",
    warning: "warning",
  } satisfies Record<NoticeTone, InfoBarSeverity>;

  const ACTION_TONES = {
    plain:
      "android:medium:bg-transparent android:medium:font-semibold android:medium:text-android-inverse-primary",
    warning: "",
  } satisfies Record<NoticeTone, string>;

  let {
    tone,
    severity,
    icon,
    title,
    body,
    runsIntoTitle = false,
    detail,
    action,
    shortcut,
    children,
    actions,
    titleLines,
    isDismissable = true,
    dismissal,
    folderNoticeId,
    takesLastTap = false,
    onDismiss,
  }: {
    tone: NoticeTone;
    severity?: InfoBarSeverity;
    icon?: Snippet | undefined;
    title: string | Snippet;
    body?: string | undefined;
    runsIntoTitle?: boolean | undefined;
    detail?: string | undefined;
    action?: NoticeAction | undefined;
    shortcut?: { readonly label: string; readonly keys: string } | undefined;
    children?: Snippet;
    actions?: Snippet | undefined;
    titleLines?: number | undefined;
    isDismissable?: boolean;
    dismissal?: NoticeAction | undefined;
    folderNoticeId?: string | undefined;
    takesLastTap?: boolean;
    onDismiss: () => void;
  } = $props();

  const platform = currentPlatform();
  const look = toastLook(platform);
  const width = new WindowWidth();
  const isSnackbar = $derived(phoneOf(platform, width.current) === "android");
  const room = getSnackbarRoom();
  const isStacked = $derived(actions !== undefined);
  const snackbar = $derived(isStacked ? SNACKBAR.stacked : SNACKBAR.row);
  const isTall = $derived(
    titleLines !== undefined ||
      body !== undefined ||
      children !== undefined ||
      isStacked,
  );
  const putsActionUnderTitle = $derived(
    (titleLines ?? 0) >= LINES_WITH_ROOM_FOR_ACTION,
  );
  const shownTitleLines = $derived(
    titleLines === undefined || !putsActionUnderTitle
      ? titleLines
      : titleLines - LINES_UNDER_TITLE,
  );
  const yieldsToWords = $derived(
    !isSnackbar && action !== undefined && titleLines === undefined,
  );

  function takeAction(): void {
    onDismiss();
    action?.run();
  }

  const closing = $derived<NoticeAction>(
    dismissal ?? { label: m.notice_dismiss(), run: onDismiss },
  );
  const runsTitleIntoBody = $derived(
    isSnackbar &&
      !isStacked &&
      runsIntoTitle &&
      detail === undefined &&
      children === undefined &&
      typeof title === "string" &&
      body !== undefined,
  );
</script>

{#snippet noIcon()}{/snippet}

{#if platform === "windows"}
  <WindowsInfoBar
    severity={severity ?? SEVERITIES[tone]}
    icon={icon ?? noIcon}
    {title}
    {body}
    {action}
    {shortcut}
    {children}
    {actions}
    {titleLines}
    {isDismissable}
    dismissal={closing}
    {folderNoticeId}
    {onDismiss}
  />
{:else}
  <div
    {@attach platform === "android" && room?.watches}
    {@attach !isSnackbar && tellsBarsOfItsHeight}
    {@attach yieldsToWords && putsActionUnderCrowdedWords}
    data-folder-notice-id={folderNoticeId}
    class={[
      "group/card flex border font-ui wrap-anywhere shadow-toast group-focus-visible:outline-2 group-focus-visible:outline-offset-2 group-focus-visible:outline-accent android:medium:rounded-android-xs",
      isSnackbar
        ? snackbar.card
        : [
            "py-md ps-lg pe-sm",
            titleLines === undefined ? "gap-md" : "gap-sm",
            putsActionUnderTitle && "flex-wrap",
            isStacked
              ? "flex-wrap items-start"
              : "items-center data-action-under-words:flex-wrap data-action-under-words:items-start ios:medium:data-action-under-words:rounded-warning-toast",
          ],
      TONES[tone],
      look.card,
      !isSnackbar && (isTall ? look.tallCard : look.oneLineCard),
    ]}
  >
    <div
      class={[
        "flex flex-1 items-start min-inline-none",
        isSnackbar
          ? [
              snackbar.words,
              action === undefined && !isStacked && SNACKBAR.wordsBeforeDismiss,
            ]
          : ["gap-md", !isTall && look.oneLineWords],
      ]}
    >
      {#if icon !== undefined}
        <span
          aria-hidden="true"
          class={["flex shrink-0 items-center text-label block-lh", look.icon]}
        >
          {@render icon()}
        </span>
      {/if}
      <div
        class={[
          "flex flex-1 flex-col min-inline-none",
          isSnackbar ? "gap-none" : "gap-2xs",
        ]}
      >
        {#if runsTitleIntoBody && typeof title === "string" && body !== undefined}
          <div class={["text-label", look.body]}>
            {#each titleAndBody(title) as part, index (index)}
              {#if part.kind === "title"}
                <p class={["inline text-label", look.title]}>{title}</p>
              {:else if part.kind === "body"}
                <p class={["inline text-label", look.body]}>{body}</p>
              {:else}
                <span aria-hidden="true">{part.text}</span>
              {/if}
            {/each}
          </div>
        {:else}
          <p
            class={[
              "text-label font-medium",
              look.title,
              titleLines !== undefined && "line-clamp-(--title-lines)",
            ]}
            style:--title-lines={shownTitleLines}
          >
            {#if typeof title === "string"}
              {title}
            {:else}
              {@render title()}
            {/if}
          </p>
          {#if body !== undefined}
            <p class={["text-label", BODY_TONES[tone], look.body]}>
              {body}
            </p>
          {/if}
          {#if detail !== undefined}
            <p class={["text-label", BODY_TONES[tone], look.body]}>
              {detail}
            </p>
          {/if}
        {/if}
        {@render children?.()}
      </div>
    </div>
    {#if action !== undefined}
      <div
        class="contents group-data-action-under-words/card:order-last group-data-action-under-words/card:flex group-data-action-under-words/card:basis-full group-data-action-under-words/card:justify-end group-data-action-under-words/card:pe-sm"
      >
        <Button
          type="button"
          look="inverse"
          aria-label={action.spokenLabel}
          aria-keyshortcuts={shortcut?.keys}
          class={[
            "px-lg text-label max-inline-3/5 min-block-touch-target group-data-action-under-words/card:max-inline-full desktop:rounded-toast-action desktop:px-sm desktop:text-caption desktop:min-block-xl",
            ACTION_TONES[tone],
            look.action,
            takesLastTap && ABOVE_LEAVING_COVER,
            titleLines !== undefined &&
              (putsActionUnderTitle
                ? "order-last basis-full max-inline-full"
                : "-my-sm shrink-0"),
          ]}
          onpointerdown={takesLastTap ? takeAction : undefined}
          onclick={takeAction}
        >
          {action.label}
        </Button>
      </div>
    {/if}
    {#if shortcut !== undefined}
      <Kbd aria-hidden="true" class="hidden desktop:inline">
        {shortcut.label}
      </Kbd>
    {/if}
    {#if isDismissable}
      <Tooltip
        label={closing.label}
        aria-label={closing.label}
        onclick={closing.run}
      >
        {#snippet child({ props })}
          <Button
            {...props}
            look="dismiss"
            class={isSnackbar
              ? snackbar.dismiss
              : "-my-sm shrink-0 block-touch-target inline-touch-target before:block-pointer-target before:inline-pointer-target desktop:my-none desktop:block-dismiss desktop:inline-dismiss"}
          >
            {#if isSnackbar}
              <Icon name="x" class="relative" />
            {:else}
              <X aria-hidden="true" size={DISMISS_ICON_SIZE} class="relative" />
            {/if}
          </Button>
        {/snippet}
      </Tooltip>
    {/if}
    {#if actions !== undefined}
      <div
        class={isSnackbar
          ? SNACKBAR.stackedActions
          : "flex basis-full flex-wrap justify-end gap-sm pe-sm"}
      >
        {@render actions()}
      </div>
    {/if}
  </div>
{/if}
