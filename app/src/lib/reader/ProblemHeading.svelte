<script lang="ts">
  import type { LucideProps } from "@lucide/svelte";
  import type { Component, Snippet } from "svelte";

  import { EmptyMedia } from "#lib/components/ui/empty/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import type { IconName } from "#lib/icons/names.ts";
  import type { Platform } from "#lib/ipc/bindings.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import type { ProblemLook } from "#lib/page/problem-look.ts";

  import {
    PROBLEM_HEAD,
    PROBLEM_TONES,
    problemLayout,
    type ProblemTone,
  } from "./problem-heading.ts";

  let {
    icon: Glyph,
    kitIcon,
    platform,
    look,
    tone,
    children,
  }: {
    icon: Component<LucideProps>;
    kitIcon?: IconName | undefined;
    platform: Platform;
    look: ProblemLook;
    tone?: ProblemTone | undefined;
    children: Snippet;
  } = $props();

  const width = new WindowWidth();
  const layout = $derived(problemLayout(platform, width.current));
</script>

<div class={PROBLEM_HEAD[layout]}>
  <EmptyMedia
    class={[
      "shrink-0",
      look.media,
      tone !== undefined && PROBLEM_TONES[layout][tone],
    ]}
  >
    {#if kitIcon === undefined}
      <Glyph size={look.iconSize} aria-hidden="true" />
    {:else}
      <Icon name={kitIcon} size={look.iconSize} />
    {/if}
  </EmptyMedia>
  <h1 tabindex="-1" class={["text-pretty", look.bookTitle]}>
    {@render children()}
  </h1>
</div>
