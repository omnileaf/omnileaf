<script lang="ts">
  import ThemeChoice from "./ThemeChoice.svelte";
  import { setThemeSetting, themeSettingForDocument } from "./theme.svelte.ts";

  let { title, hint }: { title: string; hint?: string } = $props();

  setThemeSetting(themeSettingForDocument());
</script>

{#snippet hintLine()}
  {hint}
{/snippet}

<ThemeChoice {title} hint={hint === undefined ? undefined : hintLine} />
