<script lang="ts">
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { NumberRange } from "#lib/ipc/bindings.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { missingBooksStandIn } from "#lib/series/series-stand-ins.ts";

  import { gapWords } from "./book-number-words";
  import type { SectionTileLook } from "./section-tile";

  const ICON_SIZE = 24;

  let {
    missing,
    look,
    isStandIn,
  }: {
    missing: NumberRange;
    look: SectionTileLook;
    isStandIn: boolean;
  } = $props();

  const words = $derived(
    isStandIn ? missingBooksStandIn(missing) : gapWords(missing),
  );
</script>

<div
  role="img"
  aria-label={words.label}
  class="flex flex-col gap-cover-caption"
>
  <span class={look.gap}>
    <Icon name="folder-search" size={ICON_SIZE} />
  </span>
  <span class="flex flex-col min-inline-none">
    <span class={look.title}>{words.title}</span>
    <span class={look.meta}>{m.series_gap_meta()}</span>
  </span>
</div>
