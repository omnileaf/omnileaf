<script lang="ts">
  import type { ComponentProps } from "svelte";

  import { drawAndroidListsWith } from "#lib/settings/android-list-look.svelte.ts";

  import LinkedFolders from "./LinkedFolders.svelte";

  let props: ComponentProps<typeof LinkedFolders> = $props();

  drawAndroidListsWith({ isOn: true });
</script>

<LinkedFolders {...props} />
