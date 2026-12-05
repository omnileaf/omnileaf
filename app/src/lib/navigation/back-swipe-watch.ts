import { Channel } from "@tauri-apps/api/core";

import { reportFailure } from "#lib/errors/report-failure.ts";
import { type BackSwipe, commands } from "#lib/ipc/bindings.ts";

type SwipeHandler = (swipe: BackSwipe) => void;

interface Watcher {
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
    void registerBackChannel(activeWatcher);
  }

  async function registerBackChannel(owner: Watcher): Promise<void> {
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
    if (activeWatcher !== owner) {
      registerIfNeeded();
    }
  }

  return (handle) => {
    const watcher = { handle };
    activeWatcher = watcher;
    registerIfNeeded();
    return () => {
      if (activeWatcher === watcher) {
        activeWatcher = undefined;
      }
    };
  };
}

export const watchBackSwipes = backSwipeWatch(commands.watchBackSwipes);
