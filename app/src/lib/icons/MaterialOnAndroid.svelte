<script lang="ts">
  import type { LucideProps } from "@lucide/svelte";
  import type { Component } from "svelte";

  import type { IconName } from "#lib/icons/names.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  let {
    lucide: Lucide,
    name,
    ...props
  }: LucideProps & {
    lucide: Component<LucideProps>;
    name: IconName;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const isAndroidPhone = $derived(
    phoneOf(platform, width.current) === "android",
  );
  const LUCIDE_SIZE = 24;
  const PASSED_ON = /^(?:aria-|data-)|^(?:id|role)$/u;

  const passedOn = $derived(
    Object.fromEntries(
      Object.entries(props).filter(([key]) => PASSED_ON.test(key)),
    ),
  );
  const isNamed = $derived(
    props.role !== undefined || props["aria-label"] !== undefined,
  );
  const size = $derived(props.size ?? LUCIDE_SIZE);
  const sizeValue = $derived(
    typeof size === "number" ? `${String(size)}px` : size,
  );
</script>

{#if isAndroidPhone}
  <span
    {...passedOn}
    data-icon={name}
    data-filled={props.fill !== undefined && props.fill !== "none"
      ? ""
      : undefined}
    data-lucide-size=""
    aria-hidden={isNamed ? undefined : "true"}
    class={props.class ?? undefined}
    style:--lucide-size={sizeValue}
    style:color={props.color}
  ></span>
{:else}
  <Lucide {...props} />
{/if}
