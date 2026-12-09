<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  import { OUTLINED_FIELD_BOX, OUTLINED_FIELD_LABEL } from "./looks.ts";

  let {
    label,
    labelFor,
    labelClass = "bg-background",
    isInvalid = false,
    class: className,
    children,
    trailing,
  }: {
    label: string;
    labelFor: string;
    labelClass?: ClassValue;
    isInvalid?: boolean;
    class?: ClassValue;
    children: Snippet;
    trailing?: Snippet;
  } = $props();
</script>

<div
  data-slot="outlined-field"
  class={cn(
    OUTLINED_FIELD_BOX,
    isInvalid
      ? "border-danger focus-within:border-danger android:max-medium:focus-within:inset-ring-danger"
      : "android:max-medium:focus-within:inset-ring-accent",
    className,
  )}
>
  <label
    for={labelFor}
    class={cn(
      OUTLINED_FIELD_LABEL,
      isInvalid
        ? "android:max-medium:group-focus-within/outlined-field:text-danger"
        : "android:max-medium:group-focus-within/outlined-field:text-accent",
      labelClass,
    )}
  >
    {label}
  </label>
  {@render children()}
  {@render trailing?.()}
</div>
