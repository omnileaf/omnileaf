<script lang="ts">
  import { ArchiveArrowUp, HardDrive, Unplug } from "@lucide/svelte";
  import type { Attachment } from "svelte/attachments";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { AndroidPhone } from "#lib/library/android-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { whenInView } from "#lib/paging/in-view.ts";

  import { attentionLook } from "./attention-look.ts";
  import type { Problem } from "./needs-attention.svelte";
  import type { Glyph } from "#lib/page/glyph.ts";

  import {
    type ProblemIcon,
    problemWording,
    type WordingContext,
  } from "./problem-wording";

  const ICON_SIZE = 16;
  const ANDROID_PHONE_ICON_SIZE = 24;
  const ROWS_AT_A_TIME = 50;
  const ROWS_LEFT_BEFORE_MORE = 10;
  const GLYPHS = {
    unplug: Unplug,
    "hard-drive": HardDrive,
    "archive-restore": ArchiveArrowUp,
  } satisfies Record<ProblemIcon, Glyph>;

  let {
    problems,
    context,
    onFix,
  }: {
    problems: readonly Problem[];
    context: WordingContext;
    onFix: (problem: Problem) => void;
  } = $props();

  function keyOf(problem: Problem): string {
    switch (problem.kind) {
      case "lowSpace":
        return "low-space";
      case "backupsStopped":
        return "backups-stopped";
      case "missingFolder":
        return problem.missing.folder.id;
    }
  }

  const listId = $props.id();
  const look = attentionLook(currentPlatform());
  const phone = new AndroidPhone();
  let rowsAllowed = $state(ROWS_AT_A_TIME);
  const drawn = $derived(problems.slice(0, rowsAllowed));

  function drawMoreFrom(index: number): Attachment<HTMLElement> | undefined {
    const isNearEnd = index === drawn.length - ROWS_LEFT_BEFORE_MORE;
    if (!isNearEnd || drawn.length === problems.length) {
      return undefined;
    }
    return whenInView(() => {
      rowsAllowed += ROWS_AT_A_TIME;
    });
  }
</script>

{#snippet fixButton(
  problem: Problem,
  fix: string,
  titleId: string,
  isBelow: boolean,
)}
  <Button
    type="button"
    {...look.fix}
    class={isBelow ? (look.fix.belowClass ?? look.fix.class) : look.fix.class}
    aria-describedby={titleId}
    onclick={() => {
      onFix(problem);
    }}
  >
    {fix}
  </Button>
{/snippet}

<ul class={look.list}>
  {#each drawn as problem, index (keyOf(problem))}
    {const wording = $derived(problemWording(problem, context))}
    {const titleId = $derived(`${listId}-${String(index)}`)}
    {const fixesBelow = $derived(phone.isOn && wording.fixesBelow === true)}
    <li
      {@attach drawMoreFrom(index)}
      class={[
        "flex",
        fixesBelow ? "items-start" : "items-center",
        fixesBelow ? (look.rowWithFixBelow ?? look.row) : look.row,
        phone.isOn && "ps-lg pe-xl",
      ]}
    >
      <span aria-hidden="true" class={["flex shrink-0", look.icon]}>
        {#if phone.isOn}
          <Icon name={wording.icon} size={ANDROID_PHONE_ICON_SIZE} />
        {:else}
          {const ProblemGlyph = $derived(GLYPHS[wording.icon])}
          <ProblemGlyph size={ICON_SIZE} />
        {/if}
      </span>
      <div class="flex flex-1 flex-col min-inline-none">
        <span id={titleId} class={["wrap-anywhere", look.title]}>
          {wording.title}
        </span>
        <span class={["wrap-anywhere", look.detail]}>{wording.detail}</span>
        {#if fixesBelow}
          {@render fixButton(problem, wording.fix, titleId, true)}
        {/if}
      </div>
      {#if !fixesBelow}
        {@render fixButton(problem, wording.fix, titleId, false)}
      {/if}
    </li>
  {/each}
</ul>
