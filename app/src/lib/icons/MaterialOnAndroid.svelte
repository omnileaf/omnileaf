<script lang="ts">
  import type { LucideProps } from "@lucide/svelte";
  import type { Component } from "svelte";

  import type { IconName } from "#lib/icons/names.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  import { phoneGlyphWidth } from "./phone-glyph-width.ts";

  let {
    lucide: Lucide,
    name,
    ...props
  }: LucideProps & {
    lucide: Component<LucideProps>;
    name: IconName;
  } = $props();

  const platform = currentPlatform();
  const iosWidth = platform === "ios" ? phoneGlyphWidth() : undefined;
  const isOnPhone = $derived(
    platform === "android" ||
      (iosWidth !== undefined &&
        phoneOf(platform, iosWidth.current) !== undefined),
  );
  const LUCIDE_SIZE = 24;
  const PASSED_ON = /^(?:aria-|data-|on)|^(?:id|role|title|style|tabindex)$/u;
  const NAMING = /^aria-(?!hidden$)|^(?:role|title)$/u;

  const passedOn = $derived(
    Object.fromEntries(
      Object.entries(props).filter(([key]) => PASSED_ON.test(key)),
    ),
  );
  const isNamed = $derived(
    Object.entries(props).some(
      ([key, value]) => NAMING.test(key) && value != null,
    ),
  );
  const isLabelled = $derived(
    props.title != null ||
      props["aria-label"] != null ||
      props["aria-labelledby"] != null,
  );
  const size = $derived(props.size ?? LUCIDE_SIZE);
  const sizeValue = $derived(
    typeof size === "number" ? `${String(size)}px` : size,
  );
</script>

{#if isOnPhone}
  <span
    {...passedOn}
    data-icon={name}
    data-filled={props.fill !== undefined && props.fill !== "none"
      ? ""
      : undefined}
    data-lucide-size=""
    role={props.role ?? (isLabelled ? "img" : undefined)}
    aria-hidden={props["aria-hidden"] ?? (isNamed ? undefined : "true")}
    class={props.class ?? undefined}
    style:--lucide-size={sizeValue}
    style:color={props.color}
  ></span>
{:else}
  <Lucide {...props} />
{/if}
