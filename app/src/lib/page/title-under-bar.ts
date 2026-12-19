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

/** Reports how much of the page's own title has gone under the bar, again on every scroll and whenever the title or the bar changes size. */
export function followTitleUnderBar(
  bar: HTMLElement,
  onChange: (shown: number) => void,
): () => void {
  const screen = bar.closest("main");
  if (screen === null) {
    return () => undefined;
  }
  let watchedTitle: Element | null = null;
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
    }
    onChange(
      title === null
        ? 0
        : titleShownInBar(title.getBoundingClientRect(), bar.clientHeight),
    );
  };
  const resizes = new ResizeObserver(report);
  resizes.observe(bar);
  report();
  screen.addEventListener("scroll", report, { passive: true });
  return () => {
    screen.removeEventListener("scroll", report);
    resizes.disconnect();
  };
}
