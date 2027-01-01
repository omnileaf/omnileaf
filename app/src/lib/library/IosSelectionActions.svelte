<script lang="ts">
  import { Trash } from "@lucide/svelte";
  import { Portal } from "bits-ui";
  import type { Attachment } from "svelte/attachments";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { SELECTION_REVEAL_LOOK } from "./selection-reveal.ts";
  import type { LabelsFrom } from "./series-selection";

  let {
    keepsLabels,
    reveal,
    isSpread,
    onLabels,
    onMarkRead,
    onDelete,
  }: {
    keepsLabels: boolean;
    reveal?: Attachment | undefined;
    isSpread: boolean;
    onLabels: (from: LabelsFrom) => void;
    onMarkRead: () => void;
    onDelete: () => void;
  } = $props();

  const ICON_SIZE = 20;

  const actions = $derived([
    ...(keepsLabels
      ? [
          {
            name: "categories",
            label: m.library_categories(),
            act: () => {
              onLabels("categories");
            },
          },
          {
            name: "tags",
            label: m.library_tags(),
            act: () => {
              onLabels("tags");
            },
          },
        ]
      : []),
    { name: "read", label: m.library_mark_read(), act: onMarkRead },
  ]);
</script>

<Portal to="main">
  <div
    role="group"
    {@attach reveal}
    aria-label={m.library_selection_toolbar()}
    class={[
      "fixed inset-s-page-start inset-e-page-end inset-be-floating-gap z-tab-bar flex flex-wrap items-center gap-y-sm",
      SELECTION_REVEAL_LOOK,
      isSpread ? "justify-between" : "justify-center gap-md",
    ]}
  >
    {#each actions as { name, label, act } (name)}
      <Button
        type="button"
        look="bar-button"
        class="px-md whitespace-nowrap text-foreground block-native-toolbar-button inline-auto min-inline-native-target"
        onclick={act}
      >
        {label}
      </Button>
    {/each}
    <Button
      type="button"
      look="bar-button"
      iconOnly
      label={m.library_delete()}
      class="text-foreground block-native-toolbar-button inline-native-toolbar-button"
      onclick={onDelete}
    >
      <Trash size={ICON_SIZE} aria-hidden="true" />
    </Button>
  </div>
</Portal>
