import { onNavigate, type OnNavigate } from "$app/navigation";
import type { ResolvedPathname } from "$app/types";
import { navigating, page } from "$app/state";

import { resolvedPathOf } from "#lib/navigation/app-path.ts";
import { reportFailure } from "#lib/errors/report-failure.ts";

import { READER_ROUTE_ID } from "./reader-route";
import {
  type OriginPage,
  originOnArrival,
  type ReaderArrival,
} from "./reader-way-back";
import { navigateTo } from "#lib/navigation/navigate-to.ts";

function arrivalOf(navigation: OnNavigate): ReaderArrival {
  const { from } = navigation;
  if (from === null || navigation.type === "popstate") {
    return { kind: "returned" };
  }
  return {
    kind: "fromPage",
    page: { pathname: from.url.pathname, href: resolvedPathOf(from.url) },
  };
}

function keepOnEntry(origin: OriginPage | undefined, url: URL): Promise<void> {
  if (origin === undefined) {
    return Promise.resolve();
  }
  return navigateTo(resolvedPathOf(url), {
    shallow: true,
    replace: true,
    state: { ...page.state, readerOrigin: origin },
  });
}

function arrivalWasAborted(): void {
  return undefined;
}

export function followReaderOrigin(): void {
  onNavigate((navigation) => {
    const { to } = navigation;
    if (navigation.shallow || to?.route.id !== READER_ROUTE_ID) {
      return;
    }
    const arrival = arrivalOf(navigation);
    void navigation.complete
      .then(
        () =>
          keepOnEntry(
            originOnArrival(arrival, page.state.readerOrigin),
            to.url,
          ),
        arrivalWasAborted,
      )
      .catch(reportFailure);
  });
}

function isLeavingReader(): boolean {
  const { to } = navigating;
  return to !== null && to.route.id !== READER_ROUTE_ID;
}

/** Leaves the entry alone once the reader is being left, since a write to it makes SvelteKit drop the page it is loading. */
export function forgetPagedInto(): void {
  if (page.state.readerPagedInto !== true || isLeavingReader()) {
    return;
  }
  navigateTo(resolvedPathOf(new URL(page.url.href)), {
    shallow: true,
    replace: true,
    state: { ...page.state, readerPagedInto: false },
  }).catch(reportFailure);
}

/** Does nothing once the reader is on its way to another page, whose place in history the book would take. */
export function moveWithinReader(
  href: ResolvedPathname,
  state: App.PageState = {},
): Promise<void> {
  if (isLeavingReader()) {
    return Promise.resolve();
  }
  return navigateTo(href, {
    replace: true,
    reset: state.readerPagedInto !== true,
    state: { ...state, readerOrigin: page.state.readerOrigin ?? null },
  }).catch(reportFailure);
}

function isPlainClick(event: MouseEvent): boolean {
  return (
    !event.defaultPrevented &&
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey
  );
}

/** Leaves a link opened in a new window or tab to the browser. */
export function onPlainClick(run: () => void): (event: MouseEvent) => void {
  return (event: MouseEvent): void => {
    if (isPlainClick(event)) {
      event.preventDefault();
      run();
    }
  };
}

export function movesWithinReader(
  href: ResolvedPathname,
): (event: MouseEvent) => void {
  return onPlainClick(() => {
    void moveWithinReader(href);
  });
}
