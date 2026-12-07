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
    stage = $bindable("full"),
  }: {
    bookTitle: string;
    fullPage: string;
    shortPage: string;
    look: JumpTriggerLook;
    stage?: PageStage;
  } = $props();

  let line: HTMLElement | undefined = $state();
  let named: HTMLElement | undefined = $state();
  let name: HTMLElement | undefined = $state();
  let fullPage: HTMLElement | undefined = $state();
  let shortPage: HTMLElement | undefined = $state();
  let floor: HTMLElement | undefined = $state();

  function wholeWidth(element: HTMLElement): number {
    return (
      element.offsetWidth +
      Number.parseFloat(getComputedStyle(element).marginInlineStart)
    );
  }

  $effect(() => {
    if (
      !look.shortensPage ||
      line === undefined ||
      named === undefined ||
      name === undefined ||
      fullPage === undefined ||
      shortPage === undefined ||
      floor === undefined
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
      if (title.scrollWidth + wholeWidth(full) <= room) {
        stage = "full";
        return;
      }
      const nameFloor = Math.min(least.offsetWidth, title.scrollWidth);
      stage = room - wholeWidth(short) >= nameFloor ? "short" : "tight";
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

<span bind:this={line} class={["relative", look.book]}>
  <span bind:this={named} class={["flex items-center gap-2xs", look.named]}>
    <span bind:this={name} class={look.bookName}>{bookTitle}</span>
    <ReaderIcon
      name="chevron-down"
      fallback={ChevronDown}
      isKit={look.hasKitChevron}
      size={ICON_SIZE}
      class={look.chevron}
    />
  </span>
  {#if stage !== "tight"}
    <span class={["ms-2xs truncate", look.page]}>
      {stage === "short" ? shortText : fullText}
    </span>
  {/if}
  {#if look.shortensPage}
    <span
      bind:this={fullPage}
      data-label={fullText}
      aria-hidden="true"
      class="invisible absolute ms-2xs measured-label"
    ></span>
    <span
      bind:this={shortPage}
      data-label={shortText}
      aria-hidden="true"
      class="invisible absolute ms-2xs measured-label"
    ></span>
    <span
      bind:this={floor}
      aria-hidden="true"
      class="invisible absolute inline-xl"
    ></span>
  {/if}
</span>
