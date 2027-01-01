<script lang="ts">
  import { ChevronLeft } from "@lucide/svelte";

  import type { Platform } from "#lib/ipc/bindings.ts";
  import { backIcon } from "#lib/page/top-bar.ts";

  import { readerIconSize } from "./reader-bar.ts";
  import ReaderIcon from "./ReaderIcon.svelte";

  let { platform, isKit }: { platform: Platform; isKit: boolean } = $props();
</script>

<ReaderIcon
  name={backIcon(platform)}
  fallback={ChevronLeft}
  {isKit}
  size={readerIconSize(platform)}
  class="shrink-0 rtl:-scale-x-100"
/>
