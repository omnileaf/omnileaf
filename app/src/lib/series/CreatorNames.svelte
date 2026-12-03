<script lang="ts">
  import type { SeriesCreator } from "#lib/ipc/bindings.ts";
  import { unitList } from "#lib/language/unit-list.ts";
  import { WindowWidth } from "#lib/page/breakpoints.ts";
  import { currentPlatform, isPhone } from "#lib/page/platform.ts";

  import { writerStandIn } from "#lib/screenshot-mode/stand-ins.ts";

  import CreatorName from "./CreatorName.svelte";

  const LINK =
    "rounded-link underline underline-offset-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent touch:touch-target-around";
  const TODAYS_LINK = `${LINK} text-foreground decoration-foreground/40`;
  const PHONE_LINK = `${LINK} text-native-on-button-plain`;

  let {
    creators,
    usesStandIns,
    from,
  }: {
    creators: readonly SeriesCreator[];
    usesStandIns: boolean;
    from: string;
  } = $props();

  const platform = currentPlatform();
  const width = new WindowWidth();
  const linkClass = $derived(
    isPhone(platform, width.current) ? PHONE_LINK : TODAYS_LINK,
  );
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
