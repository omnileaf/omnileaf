<script lang="ts">
  import { type LucideProps, TriangleAlert } from "@lucide/svelte";
  import type { Component } from "svelte";

  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { currentPlatform } from "#lib/page/platform.ts";

  import { CHOICE_ROW } from "./choice-row.ts";
  import { usesSetupPages } from "./setup-pages.ts";

  const ICON_SIZE = 20;

  let {
    icon: Icon,
    label,
    help,
    isOn,
    onTurn,
    isLocked = false,
    failure,
  }: {
    icon: Component<LucideProps>;
    label: string;
    help: string;
    isOn: boolean;
    onTurn: (isOn: boolean) => void;
    isLocked?: boolean;
    failure?: string | undefined;
  } = $props();

  const isSetupRow = usesSetupPages(currentPlatform());
  const headingId = $props.id();
  const helpId = `${headingId}-help`;
  const failureId = `${headingId}-failed`;
</script>

{#snippet words()}
  <h2
    id={headingId}
    class={isSetupRow
      ? CHOICE_ROW.title
      : "text-footnote font-semibold text-muted linux:text-small linux:font-medium linux:text-foreground"}
  >
    {label}
  </h2>
  <p
    id={helpId}
    class={isSetupRow
      ? CHOICE_ROW.hint
      : "text-footnote text-muted linux:text-small"}
  >
    {help}
  </p>
{/snippet}

<section
  aria-labelledby={headingId}
  class={isSetupRow
    ? CHOICE_ROW.section
    : "flex flex-wrap items-center gap-x-lg gap-y-sm linux:gap-x-md linux:px-home-card linux:py-md"}
>
  {#if isSetupRow}
    <Icon size={ICON_SIZE} aria-hidden="true" class={CHOICE_ROW.icon} />
  {/if}
  {#if isSetupRow}
    {@render words()}
  {:else}
    <div
      class="flex flex-1 flex-col gap-2xs min-inline-none linux:gap-icon-gap"
    >
      {@render words()}
    </div>
  {/if}
  <Switch
    bind:checked={() => isOn, onTurn}
    disabled={isLocked}
    aria-label={label}
    aria-describedby={failure === undefined ? helpId : `${helpId} ${failureId}`}
    class={isSetupRow
      ? "col-start-3 row-span-2 row-start-1 justify-self-end"
      : "shrink-0"}
  />
  {#if failure !== undefined}
    <p
      id={failureId}
      role="alert"
      class="col-span-3 flex basis-full items-center gap-xs text-footnote text-danger"
    >
      <TriangleAlert size={16} aria-hidden="true" />
      {failure}
    </p>
  {/if}
</section>
