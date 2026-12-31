<script lang="ts">
  import { Folder } from "@lucide/svelte";
  import { Dialog } from "bits-ui";

  import { cn } from "#lib/components/cn.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import {
    ANDROID_DIALOG_TITLE,
    CONTENT_DIALOG_PANEL,
  } from "#lib/components/ui/dialog/alert-look.ts";
  import { DialogTitle } from "#lib/components/ui/dialog/index.ts";
  import { ROW_SUBTITLE_TYPE } from "#lib/components/ui/item/looks.ts";
  import { ModalContent } from "#lib/components/ui/modal/index.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import HeaderBadge from "#lib/page/HeaderBadge.svelte";
  import { lastShown } from "#lib/page/last-shown.svelte.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getScreenshotMode } from "#lib/screenshot-mode/screenshot-mode.svelte.ts";
  import {
    folderStandIn,
    serverStandIn,
  } from "#lib/screenshot-mode/stand-ins.ts";

  import { ANDROID_FILTER_SHEET } from "./filter-sheet-look";
  import type { ShareToChoose } from "./folder-finder.svelte";
  import NoticeRoom from "#lib/notices/NoticeRoom.svelte";
  import { getSnackbarRoom, marksActionRow } from "#lib/notices/toast-room.ts";

  interface PickerWording {
    readonly lead: string;
    readonly signIn: string;
    readonly choose: string;
  }

  const SHARE_SEPARATOR = "/";
  /** Lets a keyboard reach the steps to scroll them when they don't all fit. */
  const REACHED_BY_KEYBOARD = { tabindex: 0 } as const;
  const ANDROID_TABLET_PANEL = cn(
    CONTENT_DIALOG_PANEL,
    "gap-none px-sm pbs-xl pbe-none",
  );

  let {
    choosing,
    platform,
    onContinue,
    onClose,
    onCloseAutoFocus,
  }: {
    choosing: ShareToChoose | undefined;
    platform: Platform;
    onContinue: () => void;
    onClose: () => void;
    onCloseAutoFocus?: ((event: Event) => void) | undefined;
  } = $props();

  const titleId = $props.id();
  let instructionHeight = $state(0);
  let instructionViewportHeight = $state(0);
  const snackbarRoom = getSnackbarRoom();
  const isNoticeOverInstructions = $derived((snackbarRoom?.current ?? 0) > 0);
  const scrollsInstructions = $derived(
    isNoticeOverInstructions || instructionHeight > instructionViewportHeight,
  );
  const isAndroid = $derived(platform === "android");
  const screenshotMode = getScreenshotMode();
  const shown = lastShown(() => choosing);
  const named = $derived(
    screenshotMode.isOn
      ? { folder: folderStandIn, server: serverStandIn }
      : { folder: (name: string) => name, server: (name: string) => name },
  );
  const name = $derived(named.folder(shown.current?.name ?? ""));
  const server = $derived(named.server(shown.current?.share.server ?? ""));
  const folder = $derived(
    named.folder(shown.current?.share.name.split(SHARE_SEPARATOR).at(-1) ?? ""),
  );
  const picker = $derived<PickerWording>(
    platform === "ios"
      ? {
          lead: m.missing_choose_again_ios_lead(),
          signIn: m.missing_choose_again_ios_sign_in({ server }),
          choose: m.missing_choose_again_ios_choose(),
        }
      : {
          lead: m.missing_choose_again_android_lead(),
          signIn: m.missing_choose_again_android_sign_in({ server }),
          choose: m.missing_choose_again_android_choose(),
        },
  );
  const steps = $derived([
    picker.signIn,
    m.missing_choose_again_open({ server, folder }),
    picker.choose,
  ]);
</script>

<Dialog.Root
  bind:open={
    () => choosing !== undefined,
    (isOpen: boolean) => {
      if (!isOpen) {
        onClose();
      }
    }
  }
>
  <ModalContent
    wideClass={isAndroid
      ? ANDROID_TABLET_PANEL
      : "inset-none m-auto flex flex-col gap-lg overflow-hidden rounded-panel border border-dialog-edge bg-card px-sheet-inline py-sheet-inline text-foreground fade-motion shadow-dialog block-fit inline-dialog max-block-dialog-limit max-inline-dialog-limit"}
    phoneClass={isAndroid
      ? "max-block-dialog-limit"
      : "gap-lg px-sheet-inline pbs-md pbe-sheet-bottom max-block-dialog-limit"}
    onDismiss={onClose}
    {...onCloseAutoFocus === undefined ? {} : { onCloseAutoFocus }}
  >
    {#snippet children(view)}
      {#if isAndroid}
        <div
          class={[
            "flex-1 overflow-y-auto overscroll-contain wrap-anywhere min-block-none",
            scrollsInstructions ? "touch-pan-y" : "touch-none",
          ]}
          bind:clientHeight={instructionViewportHeight}
          role="region"
          {...scrollsInstructions ? REACHED_BY_KEYBOARD : {}}
          aria-labelledby={titleId}
          onpointerdown={(event) => {
            if (scrollsInstructions) {
              event.stopPropagation();
            }
          }}
        >
          <div class="flex flex-col" bind:clientHeight={instructionHeight}>
            <div class={ANDROID_FILTER_SHEET.header}>
              <DialogTitle
                id={titleId}
                class={view === "wide"
                  ? ANDROID_DIALOG_TITLE
                  : ANDROID_FILTER_SHEET.title}
              >
                {m.missing_choose_again_title({ name })}
              </DialogTitle>
            </div>
            <Dialog.Description
              class="{ROW_SUBTITLE_TYPE} ps-lg pe-lg pbe-sm text-muted"
            >
              {picker.lead}
            </Dialog.Description>
            <ol class="flex flex-col gap-md py-sm ps-lg pe-xl">
              {#each steps as step, index (index)}
                <li class="flex items-start gap-lg">
                  <span
                    aria-hidden="true"
                    class="flex shrink-0 items-center justify-center rounded-full bg-native-accent-soft text-native-tab/native-tab font-native-tab tracking-native-tab text-native-on-button-secondary block-xl inline-xl"
                  >
                    {index + 1}
                  </span>
                  <span
                    class="text-native-row-title/native-row-title tracking-native-row-title"
                  >
                    {step}
                  </span>
                </li>
              {/each}
            </ol>
          </div>
          <NoticeRoom />
        </div>
        <div
          {@attach marksActionRow}
          class="flex shrink-0 flex-col gap-sm px-lg pbs-md pbe-native-sheet-foot-bottom"
        >
          <Button
            type="button"
            variant="primary"
            size="large"
            class="inline-full"
            onclick={onContinue}
          >
            {m.missing_continue()}
          </Button>
          <Button
            type="button"
            variant="plain"
            size="large"
            class="inline-full"
            onclick={onClose}
          >
            {m.missing_not_now()}
          </Button>
        </div>
      {:else}
        <div class="flex items-center gap-md">
          <HeaderBadge icon={Folder} look="header-accent" />
          <div class="flex flex-col gap-2xs min-inline-none">
            <DialogTitle class="text-body font-semibold">
              {m.missing_choose_again_title({ name })}
            </DialogTitle>
            <Dialog.Description class="text-label text-muted">
              {picker.lead}
            </Dialog.Description>
          </div>
        </div>
        <ol class="flex flex-col gap-md text-callout">
          {#each steps as step, index (index)}
            <li class="flex items-start gap-md">
              <span
                aria-hidden="true"
                class="flex shrink-0 items-center justify-center rounded-full bg-chip text-detail font-semibold block-xl inline-xl"
              >
                {index + 1}
              </span>
              <span>{step}</span>
            </li>
          {/each}
        </ol>
        <div {@attach marksActionRow} class="flex flex-col gap-sm">
          <Button
            type="button"
            look="primary"
            class="flex items-center justify-center px-xl font-bold min-block-touch-button ios:rounded-ios-button android:rounded-full desktop:rounded-button desktop:text-label desktop:min-block-pointer-target"
            onclick={onContinue}
          >
            {m.missing_continue()}
          </Button>
          <Button
            type="button"
            look="quiet"
            class="flex items-center justify-center px-xl min-block-touch-target ios:rounded-ios-button android:rounded-full desktop:rounded-button desktop:text-label desktop:min-block-pointer-target"
            onclick={onClose}
          >
            {m.missing_not_now()}
          </Button>
        </div>
      {/if}
    {/snippet}
  </ModalContent>
</Dialog.Root>
