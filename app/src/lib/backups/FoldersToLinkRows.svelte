<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { FolderToLink } from "#lib/ipc/bindings.ts";
  import { FOLDER_ACTION } from "#lib/library/folder-action-look.ts";
  import RowActionButton from "#lib/library/RowActionButton.svelte";
  import { m } from "#lib/paraglide/messages.js";
  import {
    folderStandIn,
    placeStandIn,
  } from "#lib/screenshot-mode/stand-ins.ts";

  let {
    folders,
    usesStandIns,
    isLinking,
    onLink,
    onGiveUp,
    label,
    rowClass,
    class: className,
  }: {
    folders: readonly FolderToLink[];
    usesStandIns: boolean;
    isLinking: boolean;
    onLink: (folder: FolderToLink) => void;
    onGiveUp?: (folder: FolderToLink) => void;
    label?: string;
    rowClass?: string;
    class?: string;
  } = $props();

  const rows = $derived.by(() => {
    const occurrences: Record<string, number> = {};
    return folders.map((folder) => {
      const hint = JSON.stringify([folder.place, folder.name]);
      const occurrence = (occurrences[hint] ?? 0) + 1;
      occurrences[hint] = occurrence;
      return { folder, key: `${hint}:${String(occurrence)}` };
    });
  });

  function nameOf(folder: FolderToLink): string {
    return usesStandIns ? folderStandIn(folder.name) : folder.name;
  }

  function wasOf(folder: FolderToLink): string {
    const place = `${folder.place} › ${folder.name}`;
    return m.backups_link_was({
      place: usesStandIns ? placeStandIn(place) : place,
    });
  }
</script>

<ul aria-label={label} class={["flex flex-col", className]}>
  {#each rows as { folder, key } (key)}
    {const name = $derived(nameOf(folder))}
    <li
      class={[
        "flex flex-wrap items-center gap-native-row-gap gap-y-sm py-sm ps-lg min-block-native-row-two",
        onGiveUp === undefined ? "pe-md" : "pe-native-row-end",
        rowClass,
      ]}
    >
      <span class="flex flex-1 items-center gap-native-row-gap max-inline-full">
        <Icon name="folder" class="shrink-0 text-muted" />
        <span class="flex flex-1 flex-col min-inline-none">
          <span class="text-body tracking-native-row-title">
            {name}
          </span>
          <span class="text-native-row-subtitle text-muted">
            {wasOf(folder)}
          </span>
        </span>
      </span>
      <span class="ms-auto flex items-center gap-native-row-gap">
        <Button
          type="button"
          variant="plain"
          aria-label={m.backups_link_folder({ name })}
          aria-disabled={isLinking || undefined}
          class="shrink-0 px-md"
          onclick={() => {
            if (!isLinking) {
              onLink(folder);
            }
          }}
        >
          {m.backups_link()}
        </Button>
        {#if onGiveUp !== undefined}
          <RowActionButton
            label={m.library_remove_folder_label({ name })}
            tooltip={m.library_remove_folder()}
            class={FOLDER_ACTION}
            onclick={() => {
              onGiveUp(folder);
            }}
          >
            <Icon name="folder-minus" />
          </RowActionButton>
        {/if}
      </span>
    </li>
  {/each}
</ul>
