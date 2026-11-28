import { createContext } from "svelte";

import type { PhonePlatform } from "#lib/page/platform.ts";
import {
  browserPreferenceStore,
  type PreferenceStore,
  StoredPreference,
} from "#lib/preferences/stored-preference.ts";

import type { SwipeSide } from "./swipe";

/** What a swipe does to a book; marking read marks a read book unread, and bookmarking a bookmarked book takes its bookmark off. */
export type SwipeAction = "bookmark" | "markRead" | "nothing";

export interface SwipeChoices {
  readonly actions: readonly SwipeAction[];
  readonly usual: Readonly<Record<SwipeSide, SwipeAction>>;
}

export const ANDROID_PHONE_SWIPES: SwipeChoices = {
  actions: ["bookmark", "markRead", "nothing"],
  usual: { towardEnd: "markRead", towardStart: "bookmark" },
};

export const MARKING_SWIPES: SwipeChoices = {
  actions: ["markRead", "nothing"],
  usual: { towardEnd: "markRead", towardStart: "nothing" },
};

const ALL_ACTIONS: readonly SwipeAction[] = ["bookmark", "markRead", "nothing"];

const KEYS: Record<SwipeSide, string> = {
  towardEnd: "omnileaf.swipeTowardEnd",
  towardStart: "omnileaf.swipeTowardStart",
};

export function swipeChoicesOn(phone: PhonePlatform | undefined): SwipeChoices {
  return phone === "android" ? ANDROID_PHONE_SWIPES : MARKING_SWIPES;
}

function parseSwipeAction(value: string | null): SwipeAction | undefined {
  return ALL_ACTIONS.find((action) => action === value);
}

export class SwipeActionsSetting {
  #chosen: Record<SwipeSide, SwipeAction | undefined> = $state({
    towardEnd: undefined,
    towardStart: undefined,
  });

  readonly #stored: Record<SwipeSide, StoredPreference>;

  constructor(store: PreferenceStore | undefined) {
    this.#stored = {
      towardEnd: new StoredPreference(store, KEYS.towardEnd),
      towardStart: new StoredPreference(store, KEYS.towardStart),
    };
    for (const side of ["towardEnd", "towardStart"] as const) {
      this.#chosen[side] = parseSwipeAction(this.#stored[side].read());
    }
  }

  actionFor(side: SwipeSide, choices: SwipeChoices): SwipeAction {
    const chosen = this.#chosen[side];
    return chosen !== undefined && choices.actions.includes(chosen)
      ? chosen
      : choices.usual[side];
  }

  choose(side: SwipeSide, action: SwipeAction): void {
    this.#chosen[side] = action;
    this.#stored[side].writeIfPossible(action);
  }
}

export function swipeActionsSettingForDocument(): SwipeActionsSetting {
  return new SwipeActionsSetting(browserPreferenceStore());
}

export const [getSwipeActionsSetting, setSwipeActionsSetting] =
  createContext<SwipeActionsSetting>();
