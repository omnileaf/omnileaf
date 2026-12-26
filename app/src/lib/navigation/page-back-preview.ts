import { page } from "$app/state";

import { type BackGestureStep, previewBackGestures } from "./back-preview";
import { isLeavingGuarded } from "./leave-guard";
import { followOverlayBack, willOverlayTakeBack } from "./overlay-back";

/** Follows Android's back gestures that would leave the page shown, while one that would close something open on it goes to that instead. */
export function followBackOutOfPage(
  follow: (step: BackGestureStep) => void,
): () => void {
  return previewBackGestures(
    follow,
    () =>
      location.pathname === page.url.pathname &&
      location.search === page.url.search,
    {
      isTaking: () => willOverlayTakeBack() || isLeavingGuarded(),
      follow: followOverlayBack,
    },
  );
}
