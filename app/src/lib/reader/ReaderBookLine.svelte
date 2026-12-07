<script lang="ts">
  import { ChevronDown } from "@lucide/svelte";

  import { m } from "#lib/paraglide/messages.js";

  import type { JumpTriggerLook } from "./jump-trigger-look.ts";
  import ReaderIcon from "./ReaderIcon.svelte";

  const ICON_SIZE = 12;

  let {
    bookTitle,
    pageNumber,
    pageCount,
    look,
  }: {
    bookTitle: string;
    pageNumber: number;
    pageCount: number;
    look: JumpTriggerLook;
  } = $props();

  let line: HTMLElement | undefined = $state();
  let named: HTMLElement | undefined = $state();
  let name: HTMLElement | undefined = $state();
  let fullPage: HTMLElement | undefined = $state();
  let shortPage: HTMLElement | undefined = $state();
  let floor: HTMLElement | undefined = $state();
  let stage: "full" | "short" | "tight" = $state("full");

  const fullText = $derived(
    m.reader_page_after_book({
      page: m.reader_page_of({ page: pageNumber, count: pageCount }),
    }),
  );
  const shortText = $derived(
    m.reader_page_after_book({
      page: m.reader_page_of_short({ page: pageNumber, count: pageCount }),
    }),
  );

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
