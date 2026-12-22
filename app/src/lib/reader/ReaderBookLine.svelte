<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";

  import type { JumpTriggerLook, PageStage } from "./jump-trigger-look.ts";
  import ReaderIcon from "./ReaderIcon.svelte";

  const ICON_SIZE = 12;

  let {
    bookTitle,
    fullPage: fullText,
    shortPage: shortText,
    look,
    showsPageCount,
    stage = $bindable("full"),
  }: {
    bookTitle: string;
    fullPage: string;
    shortPage: string;
    look: JumpTriggerLook;
    showsPageCount: boolean;
    stage?: PageStage;
  } = $props();

  let line: HTMLElement | undefined = $state();
  let named: HTMLElement | undefined = $state();
  let name: HTMLElement | undefined = $state();
  let fullPage: HTMLElement | undefined = $state();
  let shortPage: HTMLElement | undefined = $state();
  let floor: HTMLElement | undefined = $state();

  $effect(() => {
    if (
      !look.shortensPage ||
      !showsPageCount ||
      !line ||
      !named ||
      !name ||
      !fullPage ||
      !shortPage ||
      !floor
    ) {
      return undefined;
    }
    const [shown, group, title, full, short, least] = [
      line,
      named,
      name,
      fullPage,
      shortPage,
      floor,
    ];
    const fit = () => {
      const besideName = group.offsetWidth - title.clientWidth;
      const room = shown.clientWidth - besideName;
      if (title.scrollWidth + full.offsetWidth <= room) {
        stage = "full";
        return;
      }
      const nameFloor = Math.min(least.offsetWidth, title.scrollWidth);
      stage = room - short.offsetWidth >= nameFloor ? "short" : "tight";
    };
    const watching = new ResizeObserver(fit);
    for (const element of [shown, group, full, short, least]) {
      watching.observe(element);
    }
    return () => {
      watching.disconnect();
    };
  });
</script>

{#if look.shortensPage}
  <span bind:this={line} class={look.book}>
    <span bind:this={named} class={look.named}>
      <span bind:this={name} class={look.bookName}>{bookTitle}</span>
      <ReaderIcon
        name="chevron-down"
        fallback={ChevronDown}
        isKit={look.hasKitChevron}
        size={ICON_SIZE}
        class={look.chevron}
      />
    </span>
    {#if showsPageCount}
      {#if stage !== "tight"}
        <span class={look.page}>
          {stage === "short" ? shortText : fullText}
        </span>
      {/if}
      <span
        bind:this={fullPage}
        data-label={fullText}
        aria-hidden="true"
        class="invisible absolute ps-2xs measured-label"
      ></span>
      <span
        bind:this={shortPage}
        data-label={shortText}
        aria-hidden="true"
        class="invisible absolute ps-2xs measured-label"
      ></span>
      <span
        bind:this={floor}
        aria-hidden="true"
        class="invisible absolute inline-xl"
      ></span>
    {/if}
  </span>
{:else}
  <span class={look.book}>
    <span class={look.bookName}>{bookTitle}</span>
    <span
      class={[
        "flex shrink-0 items-center max-inline-full",
        showsPageCount && "gap-2xs",
        look.page,
      ]}
    >
      <ReaderIcon
        name="chevron-down"
        fallback={ChevronDown}
        isKit={look.hasKitChevron}
        size={ICON_SIZE}
        class={look.chevron}
      />
      {#if showsPageCount}
        <span class="truncate">{fullText}</span>
      {/if}
    </span>
  </span>
{/if}
