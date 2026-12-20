<script lang="ts">
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";

  import { ANDROID_DETAIL_UNDO } from "./detail-field.ts";

  let { label, onUndo }: { label: string; onUndo: () => void } = $props();
</script>

<Tooltip
  {label}
  side="bottom"
  type="button"
  aria-label={label}
  class={ANDROID_DETAIL_UNDO}
  onclick={onUndo}
>
  <Icon name="undo-2" />
</Tooltip>
