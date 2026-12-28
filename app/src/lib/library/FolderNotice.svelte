<script lang="ts">
  import { CircleAlert, CircleCheckBig } from "@lucide/svelte";
  import { onDestroy } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import {
    Alert,
    AlertDescription,
    AlertDismiss,
    AlertTitle,
    type AlertTone,
  } from "#lib/components/ui/alert/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { Glyph } from "#lib/page/glyph.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { FolderAdding } from "./folder-adding.svelte";
  import type { FolderOutcome } from "./followed-add.svelte";
  import { addsBooks, folderNameShown, problemsIn } from "./scan-wording";

  interface Props {
    readonly adding?: FolderAdding;
    readonly usesStandIns: boolean;
    readonly outcome?: FolderOutcome;
    readonly dismissOutcome?: () => void;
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
    usesStandIns,
    outcome,
    dismissOutcome = () => adding?.dismiss(),
    onDismissed,
    class: className,
  }: Props = $props();

  onDestroy(() => {
    adding?.withdrawFailure();
  });

  function emptyFolderNotice(
    outcome: FolderOutcome,
  ): EmptyFolderNotice | undefined {
    if (outcome.kind !== "scanned" || addsBooks(outcome.scan)) {
      return undefined;
    }
    const { scan } = outcome;
    const title = m.library_folder_no_books({
      name: folderNameShown(scan, usesStandIns),
    });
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

  const notice = $derived(
    emptyFolderNotice(outcome ?? adding?.outcome ?? { kind: "idle" }),
  );

  function dismiss(): void {
    dismissOutcome();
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
