import type { PageRouteId } from "$app/types";

export type Section = "library" | "browse" | "history" | "settings";

export const SECTION_PATHNAMES = {
  library: "/",
  browse: "/browse",
  history: "/history",
  settings: "/settings",
} as const satisfies Record<Section, `/${string}`>;

export const SECTION_ROUTE_IDS = {
  library: "/(app)",
  browse: "/(app)/browse",
  history: "/(app)/history",
  settings: "/(app)/settings",
} as const satisfies Record<Section, PageRouteId>;

const SECTIONS = Object.keys(SECTION_PATHNAMES).filter(
  (key): key is Section => key in SECTION_PATHNAMES,
);

export function sectionOf(pathname: string): Section {
  const [firstSegment = ""] = pathname.split("/").filter(Boolean);
  return (
    SECTIONS.find(
      (section) => SECTION_PATHNAMES[section] === `/${firstSegment}`,
    ) ?? "library"
  );
}

const SECTION_ROOT_ROUTE_IDS: readonly (string | null)[] =
  Object.values(SECTION_ROUTE_IDS);

export function isSectionRoot(routeId: string | null): boolean {
  return SECTION_ROOT_ROUTE_IDS.includes(routeId);
}

const TAB_BAR_PAGE_PREFIXES = [
  "/(app)/[...missing]",
  "/(app)/series/[id]",
  "/(app)/creator/[name]",
  "/(app)/search",
  "/(app)/settings",
] as const;

const EDIT_DETAILS_ROUTE_ID = "/(app)/series/[id]/edit";

export function showsTopTabBar(routeId: string | null): boolean {
  if (isSectionRoot(routeId)) {
    return true;
  }
  return (
    routeId !== null &&
    routeId !== EDIT_DETAILS_ROUTE_ID &&
    TAB_BAR_PAGE_PREFIXES.some((prefix) => routeId.startsWith(prefix))
  );
}

/** Whether a page draws its cover's colours behind the bar at the top. */
export function hasCoverGlow(routeId: string | null): boolean {
  return routeId === "/(app)/series/[id]";
}

const APP_SHELL_GROUP = "(app)";

export function isInAppShell(routeId: string): boolean {
  return routeId.split("/")[1] === APP_SHELL_GROUP;
}

const OUTSIDE_APP_SHELL: readonly string[] = ["first-launch", "kit", "read"];

/** SvelteKit matches an address to its route only in a later task, too late for a tap that has to move at once. */
export function isInAppShellAt(pathname: string): boolean {
  const [firstSegment = ""] = pathname.split("/").filter(Boolean);
  return !OUTSIDE_APP_SHELL.includes(firstSegment);
}
