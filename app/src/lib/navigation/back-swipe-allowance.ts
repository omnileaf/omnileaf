import { commands, type SwipeEdge } from "#lib/ipc/bindings.ts";

import { sendingNewest } from "./newest-call";

let holder: symbol | undefined;
let newestEdge: SwipeEdge | null = null;
const allowNewest = sendingNewest(allowOnPhone);

/** The root says which edge the phone follows a swipe from, so the device tests swipe no sooner. */
function markAllowedEdge(edge: SwipeEdge | null): void {
  if (edge === null) {
    delete document.documentElement.dataset.backSwipe;
  } else {
    document.documentElement.dataset.backSwipe = edge;
  }
}

async function allowOnPhone(edge: SwipeEdge | null): Promise<void> {
  const { status } = await commands.allowBackSwipe(edge);
  if (status === "ok" && edge === newestEdge) {
    markAllowedEdge(edge);
  }
}

function ask(edge: SwipeEdge | null): void {
  newestEdge = edge;
  markAllowedEdge(null);
  allowNewest(edge);
}

export class BackSwipeAllowance {
  readonly #id = Symbol("back swipe allowance");

  allow(edge: SwipeEdge | null): void {
    holder = this.#id;
    ask(edge);
  }

  withdraw(): void {
    if (holder !== this.#id) {
      return;
    }
    holder = undefined;
    ask(null);
  }
}
