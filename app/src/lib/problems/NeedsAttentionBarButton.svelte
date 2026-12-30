<script lang="ts">
  import { TriangleAlert } from "@lucide/svelte";

  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#lib/paraglide/messages.js";
  import { getLocale } from "#lib/paraglide/runtime.js";

  const ICON_SIZE = 20;
  const BADGE_PLACE =
    "absolute -inset-e-native-bar-badge-offset -inset-bs-native-bar-badge-offset";

  let {
    count,
    isOpen,
    onOpen,
  }: { count: number; isOpen: boolean; onOpen: () => void } = $props();

  const numbers = $derived(new Intl.NumberFormat(getLocale()));
</script>

<Button
  look="bar-button"
  iconOnly
  label={m.attention_count_label({ count })}
  aria-haspopup="dialog"
  aria-expanded={isOpen}
  class="relative text-on-warning aria-expanded:opacity-50"
  onclick={onOpen}
>
  <TriangleAlert aria-hidden="true" size={ICON_SIZE} />
  <Badge look="bar-count" aria-hidden="true" class={BADGE_PLACE}>
    {numbers.format(count)}
  </Badge>
</Button>
