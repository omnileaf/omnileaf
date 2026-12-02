<script lang="ts">
  import type { ComponentProps } from "svelte";

  import { Notices, setNotices } from "#lib/notices/notices.ts";
  import { startUpdateCheck } from "#lib/updates/update-check.svelte.ts";

  import Page from "./+page.svelte";

  let { data, params }: ComponentProps<typeof Page> = $props();

  const notices = setNotices(new Notices());
  startUpdateCheck(notices);
</script>

<Page {data} {params} />
