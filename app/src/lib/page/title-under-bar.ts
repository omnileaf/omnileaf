export function watchHeadingUnderBar(
  heading: Element,
  barBottom: number,
  onChange: (isUnderBar: boolean) => void,
): () => void {
  const watching = new IntersectionObserver(
    ([seen]) => {
      if (seen !== undefined) {
        onChange(
          !seen.isIntersecting &&
            seen.boundingClientRect.bottom <= (seen.rootBounds?.top ?? 0),
        );
      }
    },
    { rootMargin: `${String(-barBottom)}px 0px 0px 0px` },
  );
  watching.observe(heading);
  return () => {
    watching.disconnect();
  };
}

export function watchTitleUnderBar(
  barBottom: number,
  onChange: (isUnderBar: boolean) => void,
): () => void {
  const title = document.querySelector("main h1");
  if (title === null) {
    return () => undefined;
  }
  return watchHeadingUnderBar(title, barBottom, onChange);
}

interface TitlePlace {
  readonly top: number;
  readonly height: number;
}

export function titleShownInBar(title: TitlePlace, barBottom: number): number {
  if (title.height <= 0) {
    return title.top < barBottom ? 1 : 0;
  }
  return Math.min(Math.max((barBottom - title.top) / title.height, 0), 1);
}

/** Reports how much of the page's own title has gone under the bar as the screen scrolls and whenever the title or the bar changes size, and leaves scrolling alone once the title has wholly gone. */
export function followTitleUnderBar(
  bar: HTMLElement,
  onChange: (shown: number, title: HTMLElement | null) => void,
): () => void {
  const screen = bar.closest("main");
  if (screen === null) {
    return () => undefined;
  }
  let watchedTitle: HTMLElement | null = null;
  let stopSeeing = (): void => undefined;
  const report = (): void => {
    const title = screen.querySelector("h1");
    if (title !== watchedTitle) {
      if (watchedTitle !== null) {
        resizes.unobserve(watchedTitle);
      }
      if (title !== null) {
        resizes.observe(title);
      }
      watchedTitle = title;
      seeAgain();
    }
    onChange(
      title === null
        ? 0
        : titleShownInBar(title.getBoundingClientRect(), bar.clientHeight),
      title,
    );
  };
  const followScroll = (isFollowed: boolean): void => {
    screen.removeEventListener("scroll", report);
    if (isFollowed) {
      screen.addEventListener("scroll", report, { passive: true });
    }
  };
  const seeAgain = (): void => {
    stopSeeing();
    followScroll(true);
    stopSeeing =
      watchedTitle === null
        ? () => undefined
        : watchClearOfBar(watchedTitle, bar.clientHeight, (isClear) => {
            followScroll(isClear);
            report();
          });
  };
  const resizes = new ResizeObserver(() => {
    seeAgain();
    report();
  });
  resizes.observe(bar);
  followScroll(true);
  report();
  return () => {
    followScroll(false);
    stopSeeing();
    resizes.disconnect();
  };
}

/** Tells whether any of the title is still below the bar, without a word while nothing changes; it watches the whole window, since Android's older web views leave a scrolling element's own padding out of what they watch. */
function watchClearOfBar(
  title: Element,
  barBottom: number,
  onChange: (isClear: boolean) => void,
): () => void {
  const watching = new IntersectionObserver(
    (entries) => {
      const seen = entries.at(-1);
      if (seen !== undefined) {
        onChange(seen.isIntersecting);
      }
    },
    { rootMargin: `${String(-barBottom)}px 0px 0px 0px` },
  );
  watching.observe(title);
  return () => {
    watching.disconnect();
  };
}
