import type { Platform } from "#lib/ipc/bindings.ts";

/** What the app's own lock screen sends the page as it goes, since the system counts a covered page as shown all along. */
const LOCK_COVER_LIFTED = "omnileaf-lock-cover-lifted";

/** Whether anyone can see the page: neither in the background nor under the app lock, which only Android draws over it. */
export class SeenPage {
  #isSeen: boolean;
  #asked = 0;
  readonly #listeners = new Set<() => void>();

  constructor(
    private readonly platform: () => Platform,
    private readonly isCovered: () => Promise<boolean>,
  ) {
    this.#isSeen = false;
    this.#lookAgain();
  }

  readonly isHidden = (): boolean => !this.#isSeen;

  readonly onChange = (listener: () => void): void => {
    this.#listeners.add(listener);
  };

  follow(): () => void {
    const look = (): void => {
      this.#lookAgain();
    };
    const lifted = (): void => {
      this.#settle(document.visibilityState !== "hidden");
    };
    document.addEventListener("visibilitychange", look);
    window.addEventListener(LOCK_COVER_LIFTED, lifted);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener(LOCK_COVER_LIFTED, lifted);
    };
  }

  #lookAgain(): void {
    const isShown = document.visibilityState !== "hidden";
    if (!isShown || this.platform() !== "android") {
      this.#settle(isShown);
      return;
    }
    const asked = ++this.#asked;
    const answer = (isCovered: boolean): void => {
      if (asked === this.#asked) {
        this.#settle(!isCovered);
      }
    };
    this.isCovered().then(answer, () => {
      answer(false);
    });
  }

  #settle(isSeen: boolean): void {
    this.#asked += 1;
    if (isSeen === this.#isSeen) {
      return;
    }
    this.#isSeen = isSeen;
    for (const listener of this.#listeners) {
      listener();
    }
  }
}
