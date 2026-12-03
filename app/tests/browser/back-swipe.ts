import type { BackSwipe } from "../../src/lib/ipc/bindings.ts";
import type { FakeChannel } from "./fake-backend.ts";
import { expect } from "./fixtures.ts";

export const SCREEN_CORNER_PX = 32;
const HALFWAY = 0.5;

type Started = Extract<BackSwipe, { kind: "started" }>;
type Moved = Extract<BackSwipe, { kind: "moved" }>;

export function started(change: Partial<Started> = {}): BackSwipe {
  return {
    kind: "started",
    progress: 0,
    edge: "left",
    touchY: HALFWAY,
    corner: SCREEN_CORNER_PX,
    ...change,
  };
}

export function moved(
  progress: number,
  change: Partial<Moved> = {},
): BackSwipe {
  return {
    kind: "moved",
    progress,
    edge: "left",
    touchY: HALFWAY,
    corner: SCREEN_CORNER_PX,
    ...change,
  };
}

export class BackSwipes {
  readonly #channels: FakeChannel<BackSwipe>[] = [];

  readonly watch = (channel: FakeChannel<BackSwipe>): null => {
    this.#channels.push(channel);
    return null;
  };

  get watchers(): number {
    return this.#channels.length;
  }

  forget(): void {
    this.#channels.length = 0;
  }

  async send(...steps: readonly BackSwipe[]): Promise<void> {
    await this.#watched();
    for (const step of steps) {
      await this.#channels.at(-1)?.send(step);
    }
  }

  async sendToFirst(...steps: readonly BackSwipe[]): Promise<void> {
    await this.#watched();
    for (const step of steps) {
      await this.#channels[0]?.send(step);
    }
  }

  async #watched(): Promise<void> {
    await expect.poll(() => this.#channels.length).toBeGreaterThan(0);
  }
}
