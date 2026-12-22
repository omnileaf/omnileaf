import type { BeforeNavigate, OnNavigate } from "$app/navigation";

import { navigationStartedTo } from "./navigate-to";

const LIBRARY = "/(app)";
const SERIES = "/(app)/series/[id]";
const TILE_LINK = "[data-series-id] [data-pickable-link]";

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
  navigation: BeforeNavigate,
): HTMLElement | undefined {
  if (coverStep(navigation) !== "open") {
    return undefined;
  }
  const to = navigation.to?.url;
  if (to === undefined) {
    return undefined;
  }
  const target =
    navigation.type === "link"
      ? navigation.event.target
      : navigation.type === "goto"
        ? navigationStartedTo(to)?.activatedFrom
        : undefined;
  const link = target instanceof Element ? target.closest(TILE_LINK) : null;
  const href = link instanceof HTMLElement ? tileHref(link) : null;
  return link instanceof HTMLElement &&
    href !== null &&
    new URL(href, to).href === to.href &&
    link.closest("[inert]") === null
    ? link
    : undefined;
}

export function tileHref(link: HTMLElement): string | null {
  return link.getAttribute("href") ?? link.getAttribute("data-pickable-href");
}

export function tileScope(link: HTMLElement): string {
  return JSON.stringify([
    link.closest("[data-tab-page]")?.getAttribute("data-tab-page"),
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
): HTMLElement | undefined {
  const matches = [
    ...main.querySelectorAll<HTMLElement>(
      `${TILE_LINK}:is([href="${CSS.escape(tile.href)}"], [data-pickable-href="${CSS.escape(tile.href)}"])`,
    ),
  ].filter(
    (link) =>
      link.closest("[inert]") === null && tileScope(link) === tile.scope,
  );
  return matches.length === 1 ? matches[0] : undefined;
}
