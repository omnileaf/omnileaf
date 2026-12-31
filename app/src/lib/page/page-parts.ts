const WRAPPER = "data-page-wrapper";

/** The boxes that stand under each other in a screen, along with any wrapper that lays them out beside a panel and may draw no box of its own. */
export function pagePartsOf(screen: Element): Element[] {
  return [...screen.children].flatMap((part) =>
    part.hasAttribute(WRAPPER) ? [part, ...pagePartsOf(part)] : [part],
  );
}

export function pagePartHoldersOf(screen: Element): Element[] {
  return [screen, ...screen.querySelectorAll(`[${WRAPPER}]`)];
}
