<script lang="ts">
  import { ChevronRight } from "@lucide/svelte";

  import { resolve } from "$app/paths";

  import { creatorRoute } from "./creator-route";

  let { name, creator }: { name: string; creator: string } = $props();

  const CHEVRON_SIZE = 16;
</script>

<a
  href={resolve("/(app)/creator/[name]", creatorRoute(creator))}
  class="inline-flex items-center gap-2xs rounded-control hover:underline focus-visible:focus-ring"
>
  {name}
  <ChevronRight
    size={CHEVRON_SIZE}
    aria-hidden="true"
    class="text-muted rtl:-scale-x-100"
  />
</a>
