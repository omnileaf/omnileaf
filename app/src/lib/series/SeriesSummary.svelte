<script lang="ts">
  import { ChevronDown, ChevronUp } from "@lucide/svelte";

  import { Button } from "#lib/components/ui/button/index.ts";
  import { Icon } from "#lib/components/ui/icon/index.ts";
  import { IosPhone } from "#lib/library/ios-phone.svelte.ts";
  import { currentPlatform } from "#lib/page/platform.ts";
  import { m } from "#lib/paraglide/messages.js";

  import { SeriesView } from "./series-view.svelte.ts";

  const ICON_SIZE = 16;

  let {
    summary,
    view = new SeriesView(),
  }: { summary: string; view?: SeriesView } = $props();

  const isAndroid = currentPlatform() === "android";
  const iosPhone = new IosPhone();
  const summaryId = $props.id();
  let text: HTMLElement | undefined = $state();
  const isOpen = $derived(view.isSummaryOpen);

  $effect(() => {
    if (text === undefined) {
      return undefined;
    }
    const shown = text;
    const measure = new ResizeObserver(() => {
      view.isSummaryFolded = shown.scrollHeight > shown.clientHeight;
    });
    measure.observe(shown);
    return () => {
      measure.disconnect();
    };
  });
</script>

<div class="flex flex-col items-start gap-xs">
  <p
    bind:this={text}
    id={summaryId}
    class={[
      "text-body expanded:text-small android:text-body android:tracking-native-row-title",
      !isOpen && "line-clamp-2",
    ]}
  >
    {summary}
  </p>
  {#if view.isSummaryFolded || isOpen}
    <Button
      look="bar-icon"
      aria-expanded={isOpen}
      aria-controls={summaryId}
      class="-ms-md px-md text-body font-medium min-block-touch-target expanded:-ms-sm expanded:px-sm expanded:text-small expanded:min-block-pointer-target ios:max-medium:-mbs-sm ios:max-medium:-mbe-lg ios:max-medium:text-native-button/native-button ios:max-medium:font-native-button ios:max-medium:tracking-native-button ios:max-medium:text-native-on-button-plain android:native-target android:gap-sm android:rounded-full android:text-native-button/native-button android:font-native-button android:tracking-native-button android:text-native-on-button-plain android:block-native-button android:min-block-native-button"
      onclick={() => {
        view.isSummaryOpen = !isOpen;
      }}
    >
      {isOpen ? m.series_summary_less() : m.series_summary_more()}
      {#if isAndroid}
        <Icon
          name={isOpen ? "chevron-up" : "chevron-down"}
          class="block-native-button-icon inline-native-button-icon"
        />
      {:else if !iosPhone.isOn}
        {#if isOpen}
          <ChevronUp size={ICON_SIZE} aria-hidden="true" />
        {:else}
          <ChevronDown size={ICON_SIZE} aria-hidden="true" />
        {/if}
      {/if}
    </Button>
  {/if}
</div>
