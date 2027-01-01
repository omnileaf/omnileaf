<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";

  import { resolve } from "$app/paths";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";

  const CHEVRON_SIZE = 18;
  const textScale = new TextScale();

  let {
    route,
    label,
    value,
  }: {
    route:
      | "/(app)/settings/general/opens-on"
      | "/(app)/settings/general/language"
      | "/(app)/settings/general/time-format"
      | "/(app)/settings/library/tabs/opens-on"
      | "/(app)/settings/advanced/keep-undo"
      | "/(app)/settings/privacy/screenshot-mode/turn-off-after"
      | "/(app)/settings/reading/reading-mode"
      | "/(app)/settings/reading/tap-zones";
    label: string;
    value: string;
  } = $props();
</script>

<a
  href={resolve(route)}
  class="flex items-center gap-md py-native-row-block ps-native-row-start pe-native-row-end text-native-row-title/native-row-title tracking-native-row-title transition-control min-block-native-row active:bg-native-row-pressed ios:gap-sm"
>
  <span
    class={[
      "flex flex-1 items-center justify-between gap-x-md min-inline-none",
      "ios:flex-wrap",
      textScale.isLarge && "flex-wrap",
    ]}
  >
    <span class="flex-auto wrap-anywhere min-inline-none">{label}</span>
    <span
      class="shrink text-end wrap-anywhere text-muted min-inline-none ios:text-start"
    >
      {value}
    </span>
  </span>
  <ChevronRight
    size={CHEVRON_SIZE}
    class="shrink-0 text-muted rtl:-scale-x-100"
  />
</a>
