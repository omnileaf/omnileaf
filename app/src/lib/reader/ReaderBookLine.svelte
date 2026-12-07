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
  let isPageShort = $state(false);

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
      fullPage === undefined
    ) {
      return undefined;
    }
    const [shown, group, title, measured] = [line, named, name, fullPage];
    const fit = () => {
      const namedWidth =
        group.offsetWidth - title.clientWidth + title.scrollWidth;
      isPageShort = namedWidth + wholeWidth(measured) > shown.clientWidth;
    };
    const watching = new ResizeObserver(fit);
    for (const element of [shown, group, measured]) {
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
  <span class={["ms-2xs truncate", look.page]}>
    {isPageShort ? shortText : fullText}
  </span>
  {#if look.shortensPage}
    <span
      bind:this={fullPage}
      data-label={fullText}
      aria-hidden="true"
      class="invisible absolute ms-2xs measured-label"
    ></span>
  {/if}
</span>
