import type { BeforeNavigate, OnNavigate } from "$app/navigation";

const LIBRARY = "/(app)";
const SERIES = "/(app)/series/[id]";
const TILE_LINK = "[data-series-id] a[data-pickable-link]";

export function coverStep({
  from,
  to,
}: Pick<OnNavigate, "from" | "to">): "open" | "back" | undefined {
  if (from?.route.id === LIBRARY && to?.route.id === SERIES) {
    return "open";
  }
  if (from?.route.id === SERIES && to?.route.id === LIBRARY) {
    return "back";
  }
  return undefined;
}

export function tileOpenedBy(
  navigation: BeforeNavigate | OnNavigate,
): HTMLAnchorElement | undefined {
  if (coverStep(navigation) !== "open") {
    return undefined;
  }
  const target =
    navigation.type === "link"
      ? navigation.event.target
      : navigation.type === "goto"
        ? document.activeElement
        : undefined;
  const link = target instanceof Element ? target.closest(TILE_LINK) : null;
  return link instanceof HTMLAnchorElement &&
    link.href === navigation.to?.url.href &&
    link.closest("[inert]") === null
    ? link
    : undefined;
}

export function tileScope(link: HTMLAnchorElement): string {
  return JSON.stringify([
    link.closest("[data-tab-page]")?.getAttribute("data-tab-page") ??
      link.closest("[data-cover-tab]")?.getAttribute("data-cover-tab"),
    link
      .closest("[data-library-cover-group]")
      ?.getAttribute("data-library-cover-group"),
  ]);
}

export interface LibraryTile {
  readonly href: string;
  readonly scope: string;
}

export function returnedTile(
  main: HTMLElement,
  tile: LibraryTile,
): HTMLAnchorElement | undefined {
  const matches = [
    ...main.querySelectorAll<HTMLAnchorElement>(
      `${TILE_LINK}[href="${CSS.escape(tile.href)}"]`,
    ),
  ].filter(
    (link) =>
      link.closest("[inert]") === null && tileScope(link) === tile.scope,
  );
  return matches.length === 1 ? matches[0] : undefined;
}
