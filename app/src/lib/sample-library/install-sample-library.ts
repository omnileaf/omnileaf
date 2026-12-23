import { type FakeIpc, installFakeIpc } from "#lib/ipc/fake-ipc.ts";
import {
  displayModesFrom,
  followDisplayModes,
} from "#lib/page/display-modes.ts";

import { SAMPLE_ART_BASE } from "./sample-art.ts";
import { answeringForSections } from "#lib/ipc/section-reads.ts";

import { sampleBackend, scenarioFrom } from "./sample-backend.ts";
import { contentFor } from "./sample-content.ts";

const REMEMBERED_SCENARIO = "omnileaf.sampleScenario";
const RECENT_SEARCHES = "omnileaf.recentSearches";
const MINUTE_MS = 60_000;

/** The scenario asked for in the address, else the one asked for earlier in this tab, since the app's own navigation drops the address's query. */
function askedScenario(target: Window): URLSearchParams {
  const asked = target.location.search;
  try {
    if (asked !== "") {
      target.sessionStorage.setItem(REMEMBERED_SCENARIO, asked);
      return new URLSearchParams(asked);
    }
    return new URLSearchParams(
      target.sessionStorage.getItem(REMEMBERED_SCENARIO) ?? "",
    );
  } catch {
    return new URLSearchParams(asked);
  }
}

/** The searches the designs list stay as the person left them once the sample has put them in this tab's storage. */
function rememberSearches(target: Window, searches: readonly string[]): void {
  try {
    if (
      searches.length > 0 &&
      target.localStorage.getItem(RECENT_SEARCHES) === null
    ) {
      const now = Date.now();
      target.localStorage.setItem(
        RECENT_SEARCHES,
        JSON.stringify(
          searches.map((text, index) => ({
            text,
            atMs: now - (index + 1) * MINUTE_MS,
          })),
        ),
      );
    }
  } catch {
    return;
  }
}

export function installSampleLibrary(target: Window): void {
  const installed: FakeIpc[] = [];
  const asked = askedScenario(target);
  const scenario = scenarioFrom(asked);
  rememberSearches(target, contentFor(scenario.content).recentSearches);
  followDisplayModes(displayModesFrom(asked));
  const backend = sampleBackend(scenario, {
    emit: (event, payload) => {
      for (const ipc of installed) {
        ipc.emit(event, payload);
      }
    },
  });
  installed.push(
    installFakeIpc(target, answeringForSections(backend), SAMPLE_ART_BASE),
  );
}
