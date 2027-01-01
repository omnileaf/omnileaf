export function blurredLayers(
  element: Element,
  part?: "::before" | "::after",
): string[] {
  return getComputedStyle(element, part)
    .boxShadow.split(/,\s*(?=rgb|oklab|color)/u)
    .filter((layer) => /px \d+px [1-9]\d*px -?\d+px$/u.test(layer));
}

export function blurredShadowsAsTallAs(list: Element): string[] {
  const height = list.getBoundingClientRect().height;
  const isAsTall = (element: Element, part: "::before" | "::after") => {
    const style = getComputedStyle(element, part);
    return (
      style.content !== "none" && Number.parseFloat(style.blockSize) >= height
    );
  };
  return [...document.body.querySelectorAll("*")]
    .filter((element) => element.getBoundingClientRect().height >= height)
    .flatMap((element) => [
      ...blurredLayers(element),
      ...(["::before", "::after"] as const).flatMap((part) =>
        isAsTall(element, part) ? blurredLayers(element, part) : [],
      ),
    ]);
}
