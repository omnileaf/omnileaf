<script lang="ts">
  import { ThisDevice } from "./this-device.svelte";
  import type { WordingByDevice } from "./wording";

  let { wording }: { wording: WordingByDevice } = $props();

  const device = new ThisDevice();
</script>

{device.word === "phone" ? wording.onPhones() : wording.elsewhere()}
