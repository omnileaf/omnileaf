import { afterNavigate, beforeNavigate, onNavigate } from "$app/navigation";

import { getAndroidBackPreview } from "./android-back-preview.svelte";
import { followBackOutOfPage } from "./page-back-preview";
import { getPreviousScreens } from "./previous-screens";

/** A Back that lands on an entry the reader has rewritten is marked shallow too, though it changes the page. */
function isRewritingItsEntry({
  type,
  shallow,
}: {
  readonly type: string;
  readonly shallow: boolean;
}): boolean {
  return type === "goto" && shallow;
}

/** Has the reader follow Android's back gesture as the app's own pages do, and answers with what starts and stops it listening for one. */
export function previewReaderBack(
  screen: () => HTMLElement | undefined,
): () => () => void {
  const preview = getAndroidBackPreview();
  const previousScreens = getPreviousScreens();

  beforeNavigate((navigation) => {
    if (isRewritingItsEntry(navigation)) {
      return;
    }
    preview.navigationStarted();
    navigation.complete.catch(() => {
      preview.navigationStopped();
    });
  });

  onNavigate((navigation) => {
    if (isRewritingItsEntry(navigation)) {
      return;
    }
    const reader = screen()?.querySelector("main");
    preview.navigationGoesAhead(
      navigation.type === "popstate" &&
        preview.isDragging &&
        reader instanceof HTMLElement
        ? previousScreens.asItStands(reader)
        : undefined,
    );
  });

  afterNavigate((navigation) => {
    if (!isRewritingItsEntry(navigation)) {
      preview.navigationArrived(screen());
    }
  });

  return () =>
    followBackOutOfPage((step) => {
      const shown = screen();
      if (shown !== undefined) {
        preview.follow(step, shown);
      }
    });
}
