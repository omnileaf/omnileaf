<script lang="ts">
  import { tick } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import type { CoverStackArtwork } from "./cover-stack-artwork.svelte.ts";

  let {
    source,
    isBlurred,
    artwork,
    travelCover,
  }: {
    source: string;
    isBlurred: boolean;
    artwork: CoverStackArtwork | undefined;
    travelCover: "tile" | "heading" | undefined;
  } = $props();

  let failedSource = $state<string>();
  let displayedSource = $state<string>();
  let fadingFrom = $state<string>();

  const retained = $derived(isBlurred ? undefined : displayedSource);
  const underlay = $derived(source === retained ? fadingFrom : retained);
  const layers = $derived(
    underlay === undefined ? [source] : [underlay, source],
  );

  $effect.pre(() => {
    if (isBlurred && displayedSource !== source) {
      displayedSource = undefined;
    }
    if (isBlurred || displayedSource !== source) {
      fadingFrom = undefined;
    }
  });

  function noteFailure(src: string): void {
    if (src === source) {
      failedSource = src;
    }
  }

  function isCurrentImage(image: HTMLImageElement, src: string): boolean {
    return image.isConnected && src === source;
  }

  async function showLoaded(
    image: HTMLImageElement,
    src: string,
  ): Promise<void> {
    if (src !== source || displayedSource === src) {
      return;
    }
    if (retained === undefined) {
      failedSource = undefined;
      displayedSource = src;
      return;
    }

    try {
      await image.decode();
    } catch {
      if (isCurrentImage(image, src)) {
        noteFailure(src);
      }
      return;
    }
    if (!isCurrentImage(image, src) || displayedSource === src) {
      return;
    }
    if (isBlurred) {
      failedSource = undefined;
      displayedSource = src;
      return;
    }

    getComputedStyle(image).getPropertyValue("opacity");
    fadingFrom = retained;
    failedSource = undefined;
    displayedSource = src;
    await tick();
    await Promise.allSettled(
      image
        .getAnimations()
        .filter(
          (motion) =>
            motion instanceof CSSTransition &&
            motion.transitionProperty === "opacity",
        )
        .map((motion) => motion.finished),
    );
    if (isCurrentImage(image, src) && displayedSource === src) {
      fadingFrom = undefined;
    }
  }

  function showsWhenLoaded(src: string): Attachment<HTMLImageElement> {
    return (image) => {
      if (image.complete && image.naturalWidth > 0) {
        void showLoaded(image, src);
        return undefined;
      }
      const loaded = () => {
        void showLoaded(image, src);
      };
      image.addEventListener("load", loaded, { once: true });
      return () => {
        image.removeEventListener("load", loaded);
      };
    };
  }
</script>

{#each layers as src (src)}
  {@const isPending =
    src === source && retained !== undefined && src !== retained}
  {@const isCurrent = src === (retained ?? source)}
  <img
    {src}
    data-cover-endpoint={isCurrent ? travelCover : undefined}
    {@attach src === source && !isPending ? artwork?.watch(src) : undefined}
    {@attach showsWhenLoaded(src)}
    alt=""
    loading="lazy"
    decoding="async"
    data-failed={failedSource === src || undefined}
    onerror={() => {
      noteFailure(src);
    }}
    class={[
      "absolute inset-none object-cover block-full inline-full",
      src === source &&
        "android:max-medium:motion-loading:transition-opacity android:max-medium:motion-loading:duration-fast-effects android:max-medium:motion-loading:ease-effects",
      (isPending || (src === source && fadingFrom !== undefined)) &&
        "motion-loading:transition-opacity motion-loading:duration-fast-effects motion-loading:ease-effects",
      isBlurred && "scale-110 blur-glass",
      isPending
        ? "opacity-0!"
        : src !== displayedSource &&
          src !== underlay &&
          "android:max-medium:opacity-0",
    ]}
  />
{/each}
