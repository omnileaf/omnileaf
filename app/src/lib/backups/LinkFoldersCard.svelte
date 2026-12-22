<script lang="ts">
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { FolderToLink } from "#lib/ipc/bindings.ts";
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
    onPutOff,
  }: {
    folders: readonly FolderToLink[];
    usesStandIns: boolean;
    isLinking: boolean;
    onLink: () => void;
    onPutOff: () => void;
  } = $props();

  const titleId = $props.id();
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

<section
  data-link-folders
  aria-labelledby={titleId}
  class="mx-lg my-sm flex flex-col rounded-card border border-native-button-outline-edge pbs-lg pbe-sm"
>
  <h2
    id={titleId}
    class="px-lg pbe-xs text-native-bar-title/native-bar-title font-native-bar-title tracking-native-bar-title"
  >
    {m.backups_link_title()}
  </h2>
  <p class="px-lg text-native-row-subtitle text-muted">
    {m.backups_link_body()}
  </p>
  <ul class="mbs-sm flex flex-col">
    {#each rows as { folder, key } (key)}
      {@const name = nameOf(folder)}
      <li
        class="flex items-center gap-lg py-sm ps-lg pe-md min-block-native-row-two"
      >
        <Icon name="folder" class="shrink-0 text-muted" />
        <span class="flex flex-1 flex-col min-inline-none">
          <span class="text-body tracking-native-row-title wrap-anywhere">
            {name}
          </span>
          <span class="text-native-row-subtitle wrap-anywhere text-muted">
            {wasOf(folder)}
          </span>
        </span>
        <Button
          type="button"
          variant="plain"
          aria-label={m.backups_link_folder({ name })}
          aria-disabled={isLinking || undefined}
          class="shrink-0 px-md"
          onclick={() => {
            if (!isLinking) {
              onLink();
            }
          }}
        >
          {m.backups_link()}
        </Button>
      </li>
    {/each}
  </ul>
  <div class="flex justify-end px-md">
    <Button type="button" variant="plain" class="px-md" onclick={onPutOff}>
      {m.backups_not_now()}
    </Button>
  </div>
</section>
