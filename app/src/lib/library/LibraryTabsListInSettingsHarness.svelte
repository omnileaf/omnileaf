<script lang="ts">
  import type { ComponentProps } from "svelte";

  import { currentPlatform } from "#lib/page/platform.ts";
  import { drawAndroidListsWith } from "#lib/settings/android-list-look.svelte.ts";

  import LibraryTabsList from "./LibraryTabsList.svelte";

  let props: ComponentProps<typeof LibraryTabsList> = $props();

  drawAndroidListsWith({ isOn: currentPlatform() === "android" });
</script>

<LibraryTabsList {...props} />
