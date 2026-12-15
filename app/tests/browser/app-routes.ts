import { readdirSync } from "node:fs";

const ROUTES = new URL("../../src/routes/", import.meta.url);
const PAGE_FILE = "+page.svelte";
const ROUTE_GROUP = /^\(.+\)$/;

function routeOf(file: string): string {
  const segments = file
    .slice(0, -PAGE_FILE.length)
    .split("/")
    .filter((segment) => segment !== "" && !ROUTE_GROUP.test(segment));
  return `/${segments.join("/")}`;
}

/** Every page the app has, read from the routes folder, so a page added later is checked without being listed. */
export function everyRoute(): string[] {
  return readdirSync(ROUTES, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(PAGE_FILE))
    .map(routeOf)
    .toSorted();
}

/** The address a route opens at, or undefined while one of its parameters has no value to fill in. */
export function addressOf(
  route: string,
  filledIn: Readonly<Record<string, string>>,
): string | undefined {
  const segments = route
    .split("/")
    .map((segment) => (segment.startsWith("[") ? filledIn[segment] : segment));
  return segments.includes(undefined) ? undefined : segments.join("/");
}
