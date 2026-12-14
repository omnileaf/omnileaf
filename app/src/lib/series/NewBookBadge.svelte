<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  const PHONE_NEW =
    "android:max-medium:bg-native-button-secondary android:max-medium:py-none android:max-medium:text-native-on-button-secondary";

  let { placement = "row" }: { placement?: "row" | "cover" } = $props();
</script>

<Badge
  look="secondary"
  class={[
    PHONE_NEW,
    placement === "cover"
      ? "self-start wrap-anywhere max-inline-full min-block-xl"
      : "android:max-medium:block-xl",
  ]}
>
  {m.series_book_new()}
</Badge>
