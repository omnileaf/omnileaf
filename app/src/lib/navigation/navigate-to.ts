import { type BeforeNavigate, goto } from "$app/navigation";
import { page } from "$app/state";

import { resolvedPathOf } from "./app-path";
import type { LinkTap } from "./link-taps";

export type NavigationTarget = Parameters<typeof goto>[0];
export type NavigationOptions = NonNullable<Parameters<typeof goto>[1]>;

export interface StartedNavigation {
  readonly href: string;
  readonly activatedFrom?: HTMLElement;
  readonly tap?: Event;
  readonly options: NavigationOptions | undefined;
  readonly isAcrossOverlays: boolean;
  readonly isMadeByApp: boolean;
  readonly isCarriedOn?: boolean;
  readonly isStaying?: boolean;
}

const underway = new Map<string, StartedNavigation>();

function start(
  target: NavigationTarget,
  options: NavigationOptions | undefined,
  activation: Pick<
    StartedNavigation,
    | "isAcrossOverlays"
    | "isMadeByApp"
    | "isCarriedOn"
    | "isStaying"
    | "activatedFrom"
    | "tap"
  >,
): Promise<void> {
  const href = new URL(target, location.href).href;
  const navigation = { href, options, ...activation };
  underway.set(href, navigation);
  const forget = (): void => {
    if (underway.get(href) === navigation) {
      underway.delete(href);
    }
  };
  // eslint-disable-next-line svelte/no-navigation-without-resolve -- callers resolve the target
  const going = goto(target, options);
  going.then(forget, forget);
  return going;
}

/** SvelteKit tells `beforeNavigate` where a `goto` is headed, a moment after the call and without its options, so a navigation held back first has to carry them itself. */
export function navigateTo(
  target: NavigationTarget,
  options?: NavigationOptions,
): Promise<void> {
  return start(target, options, {
    isAcrossOverlays: false,
    isMadeByApp: false,
  });
}

export function navigateAcrossOverlays(
  target: NavigationTarget,
  options?: NavigationOptions,
): Promise<void> {
  return start(target, options, { isAcrossOverlays: true, isMadeByApp: false });
}

/** Opens a page the app chose itself rather than one the person stepped to, so the screens change without a transition. */
export function navigateByItself(
  target: NavigationTarget,
  options?: NavigationOptions,
): Promise<void> {
  return start(target, options, { isAcrossOverlays: false, isMadeByApp: true });
}

/** Moves to the page shown as it stands, which SvelteKit drops a page it is still loading for. */
export function stayOnPage(): Promise<void> {
  return start(
    resolvedPathOf(new URL(page.url.href)),
    { replace: true, reset: false, state: page.state },
    { isAcrossOverlays: false, isMadeByApp: true, isStaying: true },
  );
}

export function navigateFrom(
  target: NavigationTarget,
  activatedFrom: HTMLElement,
): Promise<void> {
  return start(target, undefined, {
    isAcrossOverlays: false,
    isMadeByApp: false,
    activatedFrom,
  });
}

/** Moves as SvelteKit does for a tapped link: one to the page shown reads that page again and adds no entry. */
export function navigateByTap(
  { event, link, url }: LinkTap,
  options?: NavigationOptions,
): Promise<void> {
  const again =
    url.href === location.href ? { replace: true, refreshAll: true } : {};
  return start(
    resolvedPathOf(url),
    { ...again, ...optionsOfLinkClick(event), ...options },
    {
      isAcrossOverlays: false,
      isMadeByApp: false,
      activatedFrom: link,
      tap: event,
    },
  );
}

/** Goes on with a navigation held back while what lay over the page closed. */
export function carryOnTo(
  target: NavigationTarget,
  options?: NavigationOptions,
): Promise<void> {
  return start(target, options, {
    isAcrossOverlays: false,
    isMadeByApp: false,
    isCarriedOn: true,
  });
}

export function isCarriedOn(to: URL): boolean {
  return navigationStartedTo(to)?.isCarriedOn === true;
}

/** Whether a move only keeps the page shown, which leaves the reader's place and focus there alone. */
export function isStaying(to: URL): boolean {
  return navigationStartedTo(to)?.isStaying === true;
}

export function isMadeByApp(to: URL): boolean {
  return navigationStartedTo(to)?.isMadeByApp === true;
}

export function navigationStartedTo(to: URL): StartedNavigation | undefined {
  return underway.get(to.href);
}

export function tapBehind(navigation: BeforeNavigate): Event | undefined {
  if (navigation.type === "link") {
    return navigation.event;
  }
  return navigation.to === null
    ? undefined
    : navigationStartedTo(navigation.to.url)?.tap;
}

function linkOption(link: Element, name: string): boolean | undefined {
  const value = link
    .closest(`[data-sveltekit-${name}]`)
    ?.getAttribute(`data-sveltekit-${name}`);
  if (value === undefined || value === null) {
    return undefined;
  }
  return value !== "off" && value !== "false";
}

export function optionsOfLinkClick(
  event: Event | undefined,
): NavigationOptions | undefined {
  const link =
    event?.target instanceof Element ? event.target.closest("a") : null;
  if (link === null) {
    return undefined;
  }
  const replace = linkOption(link, "replacestate");
  const reset = linkOption(link, "reset");
  const options: NavigationOptions = {
    ...(replace === undefined ? {} : { replace }),
    ...(reset === undefined ? {} : { reset }),
  };
  return Object.keys(options).length === 0 ? undefined : options;
}
