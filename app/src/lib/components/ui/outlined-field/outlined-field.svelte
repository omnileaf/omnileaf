<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { TextScale } from "#lib/page/text-scale.svelte.ts";

  import {
    OUTLINED_FIELD_BOX,
    OUTLINED_FIELD_LABEL,
    OUTLINED_FIELD_LABEL_ABOVE,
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

  const TALLEST_LABEL_ON_THE_OUTLINE = 32;

  const textScale = new TextScale();
  let labelHeight = $state(0);
  const isAbove = $derived(
    textScale.isLarge && labelHeight > TALLEST_LABEL_ON_THE_OUTLINE,
  );
</script>

<div
  data-slot="outlined-field"
  data-empty={isEmpty ? "" : undefined}
  style:margin-block-start={isAbove ? `${String(labelHeight)}px` : undefined}
  class={cn(
    OUTLINED_FIELD_BOX,
    isInvalid
      ? "border-danger focus-within:border-danger android:max-medium:focus-within:inset-ring-danger"
      : "android:max-medium:focus-within:inset-ring-accent",
    className,
  )}
>
  <span
    aria-hidden="true"
    data-label={label}
    bind:offsetHeight={labelHeight}
    class={[OUTLINED_FIELD_LABEL, "invisible measured-lines"]}
  ></span>
  <label
    for={labelFor}
    class={cn(
      OUTLINED_FIELD_LABEL,
      OUTLINED_FIELD_LABEL_RESTS,
      isAbove ? OUTLINED_FIELD_LABEL_ABOVE : labelClass,
      restsAtTop && OUTLINED_FIELD_LABEL_RESTS_AT_TOP,
      isInvalid
        ? "android:max-medium:text-danger"
        : "android:max-medium:group-focus-within/outlined-field:text-accent",
    )}
  >
    {label}
  </label>
  {@render children()}
  {@render trailing?.()}
</div>
