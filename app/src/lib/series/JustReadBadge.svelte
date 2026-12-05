<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#lib/paraglide/messages.js";
</script>

<Badge
  look="secondary"
  aria-hidden="true"
  class="shrink-0 rounded-small-control bg-native-button-primary py-none tracking-native-row-title wrap-anywhere text-native-on-button-primary max-inline-full min-block-xl"
>
  {m.series_book_just_read()}
</Badge>
