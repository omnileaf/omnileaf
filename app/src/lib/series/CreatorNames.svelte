<script lang="ts">
  import type { SeriesCreator } from "#lib/ipc/bindings.ts";
  import { unitList } from "#lib/language/unit-list.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPhone } from "#lib/page/platform.ts";

  import { writerStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import CreatorName from "./CreatorName.svelte";

  const LINK =
    "rounded-link focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent touch:touch-target-around";
  const UNDERLINED = "underline underline-offset-3 android:underline-offset-2";
  const TODAYS_LINK = `${LINK} ${UNDERLINED} text-foreground decoration-foreground/40`;
  const PHONE_PLAIN_LINK = `${LINK} text-native-on-button-plain`;
  const PHONE_LINK = `${PHONE_PLAIN_LINK} ${UNDERLINED}`;

  let {
    creators,
    usesStandIns,
    from,
    isPlainOnPhone = false,
    isPlain = false,
  }: {
    creators: readonly SeriesCreator[];
    usesStandIns: boolean;
    from: string;
    isPlainOnPhone?: boolean;
    isPlain?: boolean;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const linkClass = $derived.by(() => {
    if (isPlain) {
      return PHONE_PLAIN_LINK;
    }
    if (platform !== "android" && !isPhone(platform, width.current)) {
      return TODAYS_LINK;
    }
    return isPlainOnPhone ? PHONE_PLAIN_LINK : PHONE_LINK;
  });
  const parts = $derived.by(() => {
    let next = 0;
    const names = creators.map(({ name }) =>
      usesStandIns ? writerStandIn(name) : name,
    );
    return unitList()
      .formatToParts(names)
      .map((part, index) => ({
        ...part,
        index,
        creator: part.type === "element" ? creators[next++] : undefined,
      }));
  });
</script>

{#each parts as part (part.index)}
  {#if part.creator !== undefined}
    <CreatorName
      name={part.value}
      page={part.creator.name}
      seriesCount={part.creator.seriesCount}
      {from}
      {linkClass}
    />
  {:else}
    {part.value}
  {/if}
{/each}
