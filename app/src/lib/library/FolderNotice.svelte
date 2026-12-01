<script lang="ts">
  import { CircleAlert, CircleCheckBig } from "@lucide/svelte";
  import { onDestroy, untrack } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import {
    Alert,
    AlertDescription,
    AlertDismiss,
    AlertTitle,
    type AlertTone,
  } from "#lib/components/ui/alert/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { FolderScan } from "#lib/ipc/bindings.ts";
  import type { Notices, ToastHandle } from "#lib/notices/notices.ts";
  import type { Glyph } from "#lib/page/glyph.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { folderStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import { androidListLook } from "#lib/settings/android-list-look.svelte.ts";
  import type { FolderAdding, FolderOutcome } from "./folder-adding.svelte";
  import ScanToast from "./ScanToast.svelte";
  import { unsupportedLines } from "./unsupported-lines";

  interface Props {
    readonly adding: FolderAdding;
    readonly notices: Notices;
    readonly usesStandIns: boolean;
    readonly onShow?: (() => void) | undefined;
    readonly onDismissed: () => void;
    readonly class?: ClassValue;
  }

  interface EmptyFolderNotice {
    readonly tone: AlertTone;
    readonly icon: Glyph;
    readonly iconName: IconName;
    readonly title: string;
    readonly body?: string;
  }

  let {
    adding,
    notices,
    usesStandIns,
    onShow,
    onDismissed,
    class: className,
  }: Props = $props();

  let scanToast: ToastHandle | undefined;

  onDestroy(() => {
    adding.withdrawFailure();
    if (adding.isAdding) {
      scanToast?.dismiss();
    }
  });

  function shownName(scan: FolderScan): string {
    return usesStandIns ? folderStandIn(scan.name) : scan.name;
  }

  function problemsIn(scan: FolderScan): string | undefined {
    const problems = [
      scan.unreadableBooks > 0
        ? m.library_folder_unreadable_books({ count: scan.unreadableBooks })
        : undefined,
      ...unsupportedLines(scan.unsupportedBooks, scan.skippedTypes),
      scan.unreadableFolders > 0
        ? m.library_folder_unreadable_subfolders({
            count: scan.unreadableFolders,
          })
        : undefined,
    ].filter((problem) => problem !== undefined);
    return problems.length === 0 ? undefined : problems.join(" ");
  }

  const android = androidListLook();

  function isFollowedInToast(outcome: FolderOutcome): boolean {
    return (
      (!android.isOn &&
        (outcome.kind === "finding" || outcome.kind === "reading")) ||
      (outcome.kind === "scanned" && outcome.scan.books > 0)
    );
  }

  function followInToast(): void {
    scanToast = notices.present(
      ScanToast,
      (toast) => ({
        adding,
        toast,
        folderName: shownName,
        problemsIn,
        onShow,
      }),
      "polite",
    );
  }

  let wasFollowed = untrack(() => isFollowedInToast(adding.outcome));

  $effect(() => {
    const isFollowed = isFollowedInToast(adding.outcome);
    if (isFollowed && !wasFollowed) {
      untrack(followInToast);
    }
    wasFollowed = isFollowed;
  });

  function emptyFolderNotice(
    outcome: FolderOutcome,
  ): EmptyFolderNotice | undefined {
    if (outcome.kind !== "scanned" || outcome.scan.books > 0) {
      return undefined;
    }
    const { scan } = outcome;
    const title = m.library_folder_no_books({ name: shownName(scan) });
    const body = problemsIn(scan);
    if (body === undefined) {
      return {
        tone: "plain",
        icon: CircleCheckBig,
        iconName: "circle-check",
        title,
      };
    }
    return {
      tone: "warning",
      icon: CircleAlert,
      iconName: "circle-alert",
      title,
      body,
    };
  }

  const notice = $derived(emptyFolderNotice(adding.outcome));

  function dismiss(): void {
    adding.dismiss();
    onDismissed();
  }
</script>

<div role="status" class={["empty:absolute", className]}>
  {#if notice !== undefined}
    <Alert tone={notice.tone} icon={notice.icon} iconName={notice.iconName}>
      <AlertTitle>{notice.title}</AlertTitle>
      <AlertDismiss label={m.notice_dismiss()} onDismiss={dismiss} />
      {#if notice.body !== undefined}
        <AlertDescription>{notice.body}</AlertDescription>
      {/if}
    </Alert>
  {/if}
</div>
