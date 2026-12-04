import { Channel } from "@tauri-apps/api/core";

import { reportFailure } from "#lib/errors/report-failure.ts";
import { type BackSwipe, commands, type SwipeEdge } from "#lib/ipc/bindings.ts";

import { sendingNewest } from "./newest-call";

let holder: symbol | undefined;
const allowNewest = sendingNewest(commands.allowBackSwipe);

type SwipeHandler = (swipe: BackSwipe) => void;

interface Watcher {
  readonly id: symbol;
  readonly handle: SwipeHandler;
}

/** Tauri keeps the native callback for a mobile channel, so changes of watcher reuse the installed channel. */
export function backSwipeWatch(
  register: typeof commands.watchBackSwipes,
): (handle: SwipeHandler) => () => void {
  let activeWatcher: Watcher | undefined;
  let registration: "idle" | "pending" | "registered" = "idle";
  let backChannel: Channel<BackSwipe> | undefined;

  function registerIfNeeded(): void {
    if (activeWatcher === undefined || registration !== "idle") {
      return;
    }
    registration = "pending";
    void registerBackChannel(activeWatcher.id);
  }

  async function registerBackChannel(owner: symbol): Promise<void> {
    try {
      const channel = new Channel<BackSwipe>((swipe) => {
        if (backChannel === channel) {
          activeWatcher?.handle(swipe);
        }
      });
      backChannel = channel;
      if ((await register(channel)).status === "ok") {
        registration = "registered";
        return;
      }
    } catch (error) {
      reportFailure(error);
    }
    backChannel = undefined;
    registration = "idle";
    if (activeWatcher?.id !== owner) {
      registerIfNeeded();
    }
  }

  return (handle) => {
    const id = Symbol("back watcher");
    activeWatcher = { id, handle };
    registerIfNeeded();
    return () => {
      if (activeWatcher?.id === id) {
        activeWatcher = undefined;
      }
    };
  };
}

export const watchBackSwipes = backSwipeWatch(commands.watchBackSwipes);

export class BackSwipeAllowance {
  readonly #id = Symbol("back swipe allowance");

  allow(edge: SwipeEdge | null): void {
    holder = this.#id;
    allowNewest(edge);
  }

  withdraw(): void {
    if (holder !== this.#id) {
      return;
    }
    holder = undefined;
    allowNewest(null);
  }
}
