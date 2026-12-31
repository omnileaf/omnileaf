<script lang="ts">
  import type { Snippet } from "svelte";

  import { keepOwnForm } from "./breakpoints";

  let { children }: { children: Snippet } = $props();

  const ownForm = keepOwnForm();
</script>

<div class="contents" {...ownForm}>
  {@render children()}
</div>
