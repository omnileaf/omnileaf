<script lang="ts">
  import type { ComponentProps } from "svelte";

  import { Notices, setNotices } from "#lib/notices/notices.ts";

  import Page from "./+page.svelte";

  let { data, params }: ComponentProps<typeof Page> = $props();

  setNotices(new Notices());
</script>

<Page {data} {params} />
