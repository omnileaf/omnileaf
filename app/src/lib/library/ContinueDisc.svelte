<script lang="ts">
  import { Play } from "@lucide/svelte";
  import type { ClassValue } from "svelte/elements";

  import { resolve } from "$app/paths";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { Tooltip } from "#lib/components/ui/tooltip/index.ts";
  import { m } from "#lib/paraglide/messages.js";

  import type { ContinueLook } from "./continue-look";

  const ICON_SIZE = 18;

  const LOOKS = {
    disc: "bg-accent text-on-accent shadow-card-rest hover:bg-accent-hover android:max-medium:transition-shape android:max-medium:[&:is(:active,[data-pointer-down])]:rounded-android-sm android:max-medium:[&:is(:active,[data-pointer-down])]:tint-native-button-primary-pressed",
    icon: "text-muted hover:bg-hover active:bg-native-row-pressed",
  } satisfies Record<ContinueLook, string>;

  let {
    book,
    series,
    look = "disc",
    class: className,
    markClass,
  }: {
    book: string;
    series: string;
    look?: ContinueLook;
    class?: ClassValue;
    markClass?: ClassValue;
  } = $props();

  const label = $derived(m.library_continue_series({ series }));
</script>

<Tooltip {label}>
  {#snippet child({ props })}
    <a
      {...props}
      href={resolve("/read/[book]", { book })}
      aria-label={label}
      class={[
        "touch-target-around flex items-center justify-center rounded-full transition-control continue-disc focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        LOOKS[look],
        className,
      ]}
    >
      <Play
        size={ICON_SIZE}
        aria-hidden="true"
        class={["ms-2xs android:max-medium:hidden", markClass]}
      />
      <Icon
        name="play"
        class={["hidden android:max-medium:block", markClass]}
      />
    </a>
  {/snippet}
</Tooltip>
