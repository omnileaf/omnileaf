<script lang="ts">
  import { tick, untrack } from "svelte";
  import type { Attachment } from "svelte/attachments";

  import { AndroidPhone } from "./android-phone.svelte.ts";
  import type { CoverStackArtwork } from "./cover-stack-artwork.svelte.ts";
  import EvenBlurEdges from "./EvenBlurEdges.svelte";
  import { shownCovers } from "./shown-covers.ts";

  let {
    source,
    owner,
    isBlurred,
    artwork,
    travelCover,
  }: {
    source: string;
    owner: string | undefined;
    isBlurred: boolean;
    artwork: CoverStackArtwork | undefined;
    travelCover: "tile" | "heading" | undefined;
  } = $props();

  const android = new AndroidPhone();
  const edgesId = $props.id();
  const heldSource = untrack(drawnAtOnce);
  let failedSource = $state<string>();
  let displayedSource = $state(heldSource);
  let fadingFrom = $state<string>();
  let fade: Promise<void> = Promise.resolve();

  const layers = $derived(
    [...new Set([fadingFrom, displayedSource, source])].filter(
      (src) => src !== undefined,
    ),
  );
  const current = $derived(displayedSource ?? source);
  const blursEvenly = $derived(isBlurred && android.isOn);

  $effect.pre(() => {
    if (isBlurred) {
      fadingFrom = undefined;
      if (displayedSource !== source) {
        displayedSource = undefined;
      }
    }
  });

  /** Only an Android phone hides a cover while it loads, so only there is one the browser still holds drawn without waiting. */
  function drawnAtOnce(): string | undefined {
    if (!android.isOn || !shownCovers.isHeld(source)) {
      return undefined;
    }
    shownCovers.note(source, owner);
    return source;
  }

  function isAwaited(image: HTMLImageElement, src: string): boolean {
    return image.isConnected && src === source && src !== displayedSource;
  }

  async function crossfadeTo(
    image: HTMLImageElement,
    src: string,
  ): Promise<void> {
    getComputedStyle(image).getPropertyValue("opacity");
    fadingFrom = displayedSource;
    displayedSource = src;
    await tick();
    await Promise.allSettled(
      image
        .getAnimations()
        .filter((motion) => motion instanceof CSSTransition)
        .map((motion) => motion.finished),
    );
    fadingFrom = undefined;
    await tick();
  }

  async function showLoaded(
    image: HTMLImageElement,
    src: string,
  ): Promise<void> {
    if (displayedSource !== undefined) {
      try {
        await image.decode();
      } catch {
        if (isAwaited(image, src)) {
          failedSource = src;
        }
        return;
      }
      await fade;
      if (!isAwaited(image, src)) {
        return;
      }
    }
    failedSource = undefined;
    shownCovers.note(src, owner);
    if (displayedSource === undefined) {
      displayedSource = src;
    } else {
      fade = crossfadeTo(image, src);
    }
  }

  function showsWhenLoaded(src: string): Attachment<HTMLImageElement> {
    return (image) => {
      if (!isAwaited(image, src)) {
        return undefined;
      }
      if (image.complete && image.naturalWidth > 0) {
        void showLoaded(image, src);
        return undefined;
      }
      const loaded = (): void => {
        void showLoaded(image, src);
      };
      image.addEventListener("load", loaded, { once: true });
      return () => {
        image.removeEventListener("load", loaded);
      };
    };
  }
</script>

{#if blursEvenly}
  <EvenBlurEdges id={edgesId} />
{/if}
{#each layers as src (src)}
  {const isShown = $derived(src === displayedSource || src === fadingFrom)}
  {const hasEvenEdges = $derived(blursEvenly && failedSource !== src)}
  <img
    loading={src === heldSource ? "eager" : "lazy"}
    decoding={src === heldSource ? "sync" : "async"}
    {src}
    data-cover-endpoint={src === current ? travelCover : undefined}
    data-cover-art={src === current && !isBlurred ? "" : undefined}
    {@attach src === current ? artwork?.watch(src) : undefined}
    {@attach showsWhenLoaded(src)}
    alt=""
    data-failed={failedSource === src || undefined}
    onerror={() => {
      failedSource = src;
    }}
    style:filter={hasEvenEdges
      ? `blur(var(--blur-series-band)) url(#${edgesId})`
      : undefined}
    class={[
      "absolute inset-none isolate object-cover block-full inline-full",
      src === displayedSource &&
        (fadingFrom === undefined
          ? "android:max-medium:motion-loading:transition-opacity android:max-medium:motion-loading:duration-fast-effects android:max-medium:motion-loading:ease-effects android:max-medium:motion-loading:in-data-first-screen:duration-effects"
          : "motion-loading:transition-opacity motion-loading:duration-fast-effects motion-loading:ease-effects"),
      isBlurred && !hasEvenEdges && "scale-110 blur-glass",
      !isShown &&
        (src === current ? "android:max-medium:opacity-0" : "opacity-0!"),
    ]}
  />
{/each}
