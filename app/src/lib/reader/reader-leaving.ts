import { afterNavigate, beforeNavigate, onNavigate } from "$app/navigation";
import { navigating } from "$app/state";
import type { ResolvedPathname } from "$app/types";
import { reportFailure } from "#lib/errors/report-failure.ts";

import { NOTHING_BENEATH_MS } from "./nothing-beneath";
import { READER_ROUTE_ID } from "./reader-route";
import type { ReaderWayBack } from "./reader-way-back";
import { navigateTo } from "#lib/navigation/navigate-to.ts";
import {
  giveBackOverlayEntries,
  mustLeaveOverlays,
} from "#lib/navigation/overlay-back.ts";

type Outcome = "arrived" | "failed" | "nothingBeneath";

interface Watch {
  readonly started: () => void;
  readonly ended: (outcome: Outcome) => void;
}

/** SvelteKit asks nobody before a move that begins while another is under way, so a step back can be on its way without a word. */
function isNavigating(): boolean {
  return navigating.to !== null;
}

export function readerLeaving(
  wayBack: () => ReaderWayBack,
): () => Promise<void> {
  let leaving: Promise<void> | undefined;
  let watch: Watch | undefined;

  beforeNavigate(({ complete }) => {
    const current = watch;
    current?.started();
    void complete.catch(() => {
      if (watch === current && !isNavigating()) {
        current?.ended("failed");
      }
    });
  });

  onNavigate((navigation) => {
    const current = watch;
    if (current !== undefined) {
      void navigation.complete.then(
        () => {
          current.ended("arrived");
        },
        () => {
          current.ended("failed");
        },
      );
    }
  });

  afterNavigate((navigation) => {
    const isOwnWrite = navigation.type === "goto" && navigation.shallow;
    if (navigation.to?.route.id === READER_ROUTE_ID && !isOwnWrite) {
      leaving = undefined;
    }
  });

  function goBackThroughHistory(): Promise<Outcome> {
    return new Promise((end) => {
      let hasStarted = false;
      const noNavigation = setTimeout(() => {
        finish("nothingBeneath");
      }, NOTHING_BENEATH_MS);

      function finish(outcome: Outcome): void {
        clearTimeout(noNavigation);
        removeEventListener("popstate", popped);
        watch = undefined;
        end(outcome);
      }

      function popped(): void {
        clearTimeout(noNavigation);
        setTimeout(() => {
          if (!hasStarted && !isNavigating()) {
            finish("failed");
          }
        }, 0);
      }

      addEventListener("popstate", popped, { once: true });
      watch = {
        started: () => {
          hasStarted = true;
          clearTimeout(noNavigation);
        },
        ended: finish,
      };
      history.back();
    });
  }

  function replaceWith(href: ResolvedPathname): Promise<Outcome> {
    return navigateTo(href, { replace: true }).then(
      (): Outcome => "arrived",
      (error: unknown): Outcome => {
        reportFailure(error);
        return "failed";
      },
    );
  }

  async function start(): Promise<Outcome> {
    const way = wayBack();
    if (mustLeaveOverlays()) {
      await giveBackOverlayEntries();
    }
    if (way.kind === "replace") {
      return replaceWith(way.href);
    }
    const outcome = await goBackThroughHistory();
    return outcome === "nothingBeneath"
      ? replaceWith(way.fallbackHref)
      : outcome;
  }

  return () => {
    leaving ??= start().then((outcome) => {
      if (outcome === "failed") {
        leaving = undefined;
      }
    });
    return leaving;
  };
}
