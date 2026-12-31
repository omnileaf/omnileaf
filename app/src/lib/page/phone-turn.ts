import { WindowWidth } from "./breakpoints.ts";
import { currentPlatform, isPhone } from "./platform.ts";

const ON_ITS_SIDE = "(orientation: landscape)";

/** Tells when an iPhone is turned, as what hangs from a row of a list is left behind when the list moves under it. */
export function watchIphoneTurn(onTurn: () => void): () => void {
  const width = new WindowWidth();
  const side = window.matchMedia(ON_ITS_SIDE);
  const tell = (): void => {
    const platform = currentPlatform();
    if (platform === "ios" && isPhone(platform, width.current)) {
      onTurn();
    }
  };
  side.addEventListener("change", tell);
  return () => {
    side.removeEventListener("change", tell);
  };
}
