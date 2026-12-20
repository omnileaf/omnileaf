<script lang="ts">
  import { CircleAlert } from "@lucide/svelte";
  import type { Attachment } from "svelte/attachments";
  import type { ClassValue } from "svelte/elements";

  import { cn } from "#lib/components/cn.ts";
  import { currentPlatform, isPointer } from "#lib/page/platform.ts";

  const ICON_SIZE = 16;

  let {
    message,
    class: className,
  }: {
    message: string;
    class?: ClassValue | undefined;
  } = $props();

  const showsIcon = isPointer(currentPlatform());

  const comesIntoView: Attachment<HTMLElement> = (line) => {
    line.scrollIntoView({ block: "nearest" });
  };
</script>

<p
  role="alert"
  class={cn("flex items-center gap-xs text-footnote text-danger", className)}
  {@attach comesIntoView}
>
  {#if showsIcon}
    <CircleAlert size={ICON_SIZE} class="shrink-0" aria-hidden="true" />
  {/if}
  <span>{message}</span>
</p>
