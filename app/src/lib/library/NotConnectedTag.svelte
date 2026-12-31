<script lang="ts">
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  const TAG_ICON_SIZE = 12;

  const LOOKS = {
    outlined: "ring-1 ring-control-edge ring-inset",
    filled: "bg-background",
    soft: "bg-danger-soft text-native-on-button-destructive",
  } as const;

  let {
    look = currentPlatform() === "ios" ? "soft" : "outlined",
    class: className,
  }: { look?: keyof typeof LOOKS; class?: ClassValue } = $props();
</script>

<span
  data-slot="not-connected-tag"
  class={cn(
    "inline-flex shrink-0 items-center gap-xs rounded-full px-sm py-2xs text-caption font-semibold whitespace-nowrap text-danger",
    LOOKS[look],
    className,
  )}
>
  <Icon name="unplug" size={TAG_ICON_SIZE} />
  {m.library_not_connected()}
</span>
