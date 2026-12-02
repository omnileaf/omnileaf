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
