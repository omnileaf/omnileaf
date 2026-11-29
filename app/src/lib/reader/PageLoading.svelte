<script lang="ts">
  import { Spinner } from "#lib/components/ui/spinner/index.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, phoneOf } from "#lib/page/platform.ts";

  const SPINNER_SIZE = 20;

  let { label }: { label: string } = $props();

  const width = new WindowWidth();
  const labelInk = $derived(
    phoneOf(currentPlatform(), width.current) === "android"
      ? "text-foreground"
      : "text-muted",
  );
</script>

<Spinner size={SPINNER_SIZE} class="text-muted" />
<p class={["text-small", labelInk]}>{label}</p>
