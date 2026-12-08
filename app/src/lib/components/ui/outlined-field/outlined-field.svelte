<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";

  import {
    OUTLINED_FIELD_BOX,
    OUTLINED_FIELD_LABEL,
    OUTLINED_FIELD_LABEL_RESTS,
    OUTLINED_FIELD_LABEL_RESTS_AT_TOP,
  } from "./looks.ts";

  let {
    label,
    labelFor,
    labelClass = "bg-background",
    isInvalid = false,
    isEmpty,
    restsAtTop = false,
    class: className,
    children,
    trailing,
  }: {
    label: string;
    labelFor: string;
    labelClass?: ClassValue;
    isInvalid?: boolean;
    isEmpty: boolean;
    restsAtTop?: boolean;
    class?: ClassValue;
    children: Snippet;
    trailing?: Snippet;
  } = $props();
</script>

<div
  data-slot="outlined-field"
  data-empty={isEmpty ? "" : undefined}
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
      OUTLINED_FIELD_LABEL_RESTS,
      restsAtTop && OUTLINED_FIELD_LABEL_RESTS_AT_TOP,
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
