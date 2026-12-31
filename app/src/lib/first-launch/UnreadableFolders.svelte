<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";
  import { tick } from "svelte";

  import {
    Alert,
    AlertActions,
    AlertButton,
    AlertDescription,
    AlertTitle,
  } from "#lib/components/ui/alert/index.ts";
  import {
    commands,
    type MissingFolder,
    type Platform,
  } from "#lib/ipc/bindings.ts";
  import FindFolderSheet from "#lib/library/FindFolderSheet.svelte";
  import {
    ALERT_TEXT_BUTTON,
    type CardAction,
    missingFolderCardOf,
  } from "#lib/library/missing-folder-card.ts";
  import type { MissingFolderActions } from "#lib/library/missing-folder-notices.ts";
  import { noticingFolderFinder } from "#lib/library/noticing-folder-finder.ts";
  import { rescanFolderReportingFailure } from "#lib/library/rescan-folder.ts";
  import { shownFolderName } from "#lib/library/shown-folder-name.ts";
  import {
    MAY_LAPSE,
    noticeFailure,
    noticeIfFailed,
  } from "#lib/notices/notice-failure.ts";
  import { getNotices } from "#lib/notices/notices.ts";
  import { showLibraryFolder } from "#lib/page/show-file.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { standInMissingFolder } from "#lib/screenshot-mode/stand-ins.ts";

  import type { FolderCause } from "./folder-causes.svelte.ts";
  import { platformFixFor } from "./platform-fix.ts";

  interface Card {
    readonly key: string;
    readonly title: string;
    readonly body: string;
    readonly actions: readonly CardAction[];
  }

  let {
    platform,
    causes,
    usesStandIns,
    onChanged,
  }: {
    platform: Platform;
    causes: readonly FolderCause[];
    usesStandIns: boolean;
    onChanged: () => Promise<void>;
  } = $props();

  const notices = getNotices();
  const isAndroid = $derived(platform === "android");
  let shareOpener: HTMLElement | undefined;

  const finder = noticingFolderFinder(notices, settled, () => usesStandIns);
  const waysOut: Partial<MissingFolderActions> = {
    find: (missing, opener) => {
      finder.find(missing, () => {
        shareOpener = opener;
      });
    },
    signIn: (missing) => {
      void signInTo(missing);
    },
    tryAgain: (missing) => {
      void readAgain(missing);
    },
    showFolder: ({ folder }) => {
      void showLibraryFolder(
        { id: folder.id, name: shownFolderName(folder, usesStandIns) },
        notices,
      );
    },
  };

  const cards = $derived(
    causes
      .flatMap((cause) => cardOf(cause) ?? [])
      .filter(
        ({ key }, index, every) =>
          every.findIndex((card) => card.key === key) === index,
      ),
  );

  /** The platform's fix names no folder, so every folder it is right for shares one card. */
  function cardOf(cause: FolderCause): Card | undefined {
    if (cause.kind === "waiting") {
      return undefined;
    }
    const missing = cause.kind === "missing" ? cause.missing : undefined;
    const fix = platformFixFor(platform, missing?.problem.kind);
    if (fix !== undefined) {
      return {
        key: "platform-fix",
        title: m.first_launch_ready_fix_title(),
        body: fix,
        actions: [],
      };
    }
    return missing === undefined
      ? undefined
      : {
          key: missing.folder.id,
          ...missingFolderCardOf({
            missing,
            shown: usesStandIns ? standInMissingFolder(missing) : missing,
            isStillFailing: false,
            handlers: waysOut,
            platform,
            isAndroidPhone: isAndroid,
          }),
        };
  }

  async function settled(): Promise<void> {
    await onChanged();
    await tick();
    if (document.activeElement === document.body) {
      document
        .querySelector<HTMLHeadingElement>("h1")
        ?.focus({ preventScroll: true });
    }
  }

  async function readAgain({ folder }: MissingFolder): Promise<void> {
    noticeIfFailed(
      notices,
      await rescanFolderReportingFailure(folder.id),
      m.library_rescan_failed({ name: shownFolderName(folder, usesStandIns) }),
      MAY_LAPSE,
    );
    await settled();
  }

  async function signInTo(missing: MissingFolder): Promise<void> {
    const failed = m.missing_sign_in_failed_title({
      name: shownFolderName(missing.folder, usesStandIns),
    });
    const signedIn = await commands.signInToLibraryFolder(missing.folder.id);
    if (signedIn.status === "error") {
      noticeIfFailed(notices, signedIn, failed, MAY_LAPSE);
    } else if (signedIn.data === "failed") {
      noticeFailure(notices, failed, MAY_LAPSE);
    } else if (signedIn.data === "signedIn") {
      await readAgain(missing);
    }
  }

  function returnFocusFromSheet(event: Event): void {
    const opener = shareOpener;
    shareOpener = undefined;
    if (opener?.isConnected === true) {
      event.preventDefault();
      opener.focus({ preventScroll: true });
    }
  }
</script>

{#each cards as card (card.key)}
  <Alert
    tone="warning"
    icon={TriangleAlert}
    iconName="triangle-alert"
    role="alert"
    class="ios-grouped:rounded-native-group ios-grouped:bg-warning-soft"
  >
    <AlertTitle class="ios-grouped:font-semibold">{card.title}</AlertTitle>
    <AlertDescription>{card.body}</AlertDescription>
    {#if card.actions.length > 0}
      <AlertActions class={isAndroid ? "-ms-md mbs-xs" : "col-span-2 -ms-md"}>
        {#each card.actions as action, index (index)}
          <AlertButton
            emphasis="quiet"
            class={ALERT_TEXT_BUTTON}
            aria-label={action.name}
            onclick={action.run}
          >
            {action.label}
          </AlertButton>
        {/each}
      </AlertActions>
    {/if}
  </Alert>
{/each}

<FindFolderSheet {finder} {platform} onCloseAutoFocus={returnFocusFromSheet} />
