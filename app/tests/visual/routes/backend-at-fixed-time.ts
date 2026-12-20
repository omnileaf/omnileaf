import { AsyncLocalStorage } from "node:async_hooks";

import type { FakeBackend } from "../../browser/fake-backend.ts";

const pinnedNow = new AsyncLocalStorage<number>();
const realNow = Date.now.bind(Date);

function letCallsPinTheClock(): void {
  Date.now = () => pinnedNow.getStore() ?? realNow();
}

export function backendAtFixedTime(
  backend: FakeBackend,
  now: Date,
): FakeBackend {
  letCallsPinTheClock();
  return new Proxy(backend, {
    get(target, name, receiver): unknown {
      const value: unknown = Reflect.get(target, name, receiver);
      if (typeof value !== "function") {
        return value;
      }
      return (...args: unknown[]): unknown =>
        pinnedNow.run(now.getTime(), (): unknown =>
          Reflect.apply(value, target, args),
        );
    },
  });
}
