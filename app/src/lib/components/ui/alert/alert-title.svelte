<script lang="ts">
  import type { HTMLAttributes } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  import { ALERT_TITLE_TYPE } from "./tones.ts";

  let {
    level,
    class: className,
    children,
    ...restProps
  }: HTMLAttributes<HTMLElement> & { level?: 2 | 3 | 4 } = $props();
</script>

<svelte:element
  this={level === undefined ? "p" : `h${String(level)}`}
  data-slot="alert-title"
  class={cn(
    ALERT_TITLE_TYPE,
    "col-start-2 font-medium android:group-has-data-alert-dismiss/alert:pe-2xl windows:font-semibold",
    className,
  )}
  {...restProps}
>
  {@render children?.()}
</svelte:element>
