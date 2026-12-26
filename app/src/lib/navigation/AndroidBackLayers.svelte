<script lang="ts">
  import type { Attachment } from "svelte/attachments";

  import { ANDROID_BACK_TRANSITIONS, placedTransform } from "./back-preview";
  import type { AndroidBackPreview } from "./android-back-preview.svelte";
  import { areaStyle, showCopy } from "./previous-screens";

  let {
    preview,
    coversFrame = false,
  }: { preview: AndroidBackPreview; coversFrame?: boolean } = $props();

  const frame = $derived(preview.frame);
  const isCancelling = $derived(preview.phase === "cancelling");
  const leavingCopy = $derived(preview.leavingCopy);
  const enteringPlace = $derived(
    (isCancelling ? preview.restingFrame : frame)?.entering,
  );
  const appFrame = $derived(coversFrame ? preview.behind?.frame : undefined);

  function showNavigation(navigation: HTMLElement): Attachment<HTMLElement> {
    return (holder) => {
      holder.append(navigation);
    };
  }
</script>

{#snippet entering(place: string)}
  <div
    data-screen-copy
    class={["flex flex-col overflow-hidden bg-background", place]}
    style:transform={enteringPlace === undefined
      ? undefined
      : placedTransform(enteringPlace)}
    style:transition={isCancelling
      ? ANDROID_BACK_TRANSITIONS.springBack
      : undefined}
    style:border-radius="{preview.cornerPx}px"
  >
    {#if preview.behind !== undefined}
      <div class="contents" {@attach showCopy(preview.behind)}></div>
    {/if}
  </div>
{/snippet}

{#if preview.area !== undefined && frame !== undefined && (preview.phase === "following" || isCancelling)}
  <div
    aria-hidden="true"
    inert
    data-previous-screen
    class="pointer-events-none fixed overflow-hidden"
    style={areaStyle(preview.area)}
  >
    {#if appFrame !== undefined}
      <div class={appFrame.className}>
        {@render entering("order-2 flex-1")}
        {#if appFrame.navigation !== undefined}
          <div
            class="contents"
            {@attach showNavigation(appFrame.navigation)}
          ></div>
        {/if}
      </div>
    {:else}
      {@render entering("block-full inline-full")}
    {/if}
    <div
      class="absolute inset-none bg-native-back-preview-scrim"
      style:opacity={frame.scrimOpacity}
    ></div>
  </div>
{/if}
{#if preview.commit !== undefined}
  {@const leaving = preview.commit}
  <div
    aria-hidden="true"
    inert
    data-leaving-screen
    class="pointer-events-none fixed z-notice overflow-hidden"
    style={areaStyle(leaving.area)}
  >
    <div
      class="absolute inset-none bg-native-back-preview-scrim"
      style:opacity={leaving.isPlaying ? 0 : leaving.scrimOpacity}
      style:transition={ANDROID_BACK_TRANSITIONS.leavingScrim}
    ></div>
    <div
      class="flex flex-col overflow-hidden bg-background block-full inline-full"
      style:transform={placedTransform(
        leaving.isPlaying ? leaving.to : leaving.from,
      )}
      style:opacity={leaving.isPlaying ? 0 : 1}
      style:border-radius="{preview.cornerPx}px"
      style:transition={ANDROID_BACK_TRANSITIONS.leaving}
    >
      {#if leavingCopy !== undefined}
        <div class="contents" {@attach showCopy(leavingCopy)}></div>
      {/if}
    </div>
  </div>
{/if}
