<script lang="ts">
  import type { HTMLButtonAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { variantClasses } from "#lib/components/ui/button/looks.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { ALERT_TONES, getAlertTone } from "./tones.ts";

  const BUTTON =
    "rounded-full px-lg text-detail font-bold transition-control min-block-touch-target focus-visible:focus-ring disabled:opacity-60 macos:rounded-control windows:rounded-control desktop:px-md desktop:min-block-compact-button linux:rounded-shadcn-button";
  const QUIET =
    "border border-current/35 enabled:hover:bg-hover enabled:active:bg-pressed";
  const STRONG = "enabled:hover:opacity-85 enabled:active:opacity-70";

  let {
    emphasis,
    class: className,
    children,
    ...restProps
  }: HTMLButtonAttributes & { emphasis: "strong" | "quiet" } = $props();

  const tone = getAlertTone();
  const platform = currentPlatform();
</script>

<button
  type="button"
  class={cn(
    platform === "windows"
      ? variantClasses("secondary", "regular", false, platform)
      : [
          BUTTON,
          platform !== "android" && "medium:rounded-control",
          emphasis === "strong"
            ? [ALERT_TONES[tone()].strongAction, STRONG]
            : QUIET,
        ],
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</button>
