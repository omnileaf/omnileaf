<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  const PHONE_NEW =
    "android:max-medium:bg-native-button-secondary android:max-medium:py-none android:max-medium:text-native-on-button-secondary";

  let { placement = "row" }: { placement?: "row" | "cover" } = $props();
</script>

<Badge
  look="secondary"
  aria-hidden={placement === "cover" ? true : undefined}
  class={[
    PHONE_NEW,
    placement === "cover"
      ? "pointer-events-none absolute inset-s-xs inset-e-xs inset-be-xs ms-auto wrap-anywhere inline-fit min-block-xl"
      : "android:max-medium:block-xl",
  ]}
>
  {m.series_book_new()}
</Badge>
