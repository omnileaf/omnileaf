<script lang="ts">
  import type { LucideIcon } from "@lucide/svelte";
  import type { Snippet } from "svelte";

  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { problemScreenLook } from "#lib/page/problem-look.ts";

  let {
    icon: Icon,
    title,
    body,
    detail,
    actions,
  }: {
    icon: LucideIcon;
    title: string;
    body: string;
    detail?: string;
    actions: Snippet;
  } = $props();

  const width = new WindowWidth();
  const look = $derived(problemScreenLook(currentPlatform(), width.current));
</script>

<section
  class={[
    "mx-auto flex flex-col ios:medium:my-auto ios:medium:pbs-none ios:medium:pbe-empty-lift",
    look.section,
  ]}
>
  <div class={["flex items-center max-inline-full", look.head]}>
    <span class={["flex shrink-0 items-center justify-center", look.icon]}>
      <Icon aria-hidden="true" size={look.iconSize} class={look.glyph} />
    </span>
    <h1 tabindex="-1" class={["wrap-break-word max-inline-full", look.title]}>
      {title}
    </h1>
  </div>
  <p class={["wrap-break-word max-inline-full", look.body]}>{body}</p>
  {#if detail !== undefined}
    <p dir="ltr" class={["self-stretch", look.detail]}>
      {detail}
    </p>
  {/if}
  <div class={["mbs-sm flex", look.actions]}>
    {@render actions()}
  </div>
</section>
