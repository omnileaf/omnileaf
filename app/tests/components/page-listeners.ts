import { vi } from "vitest";

interface Heard {
  readonly listener: unknown;
  readonly type: string;
}

type Asked = [
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
];

/** Follows what is told to listen to the window and the document from now on, until the mocks are restored. */
export function pageListeners(): { readonly left: () => readonly string[] } {
  let heard: readonly Heard[] = [];
  for (const place of [window, document]) {
    const add = place.addEventListener.bind(place);
    const remove = place.removeEventListener.bind(place);
    vi.spyOn(place, "addEventListener").mockImplementation(
      (...asked: Asked) => {
        heard = [...heard, { type: asked[0], listener: asked[1] }];
        add(...asked);
      },
    );
    vi.spyOn(place, "removeEventListener").mockImplementation(
      (...asked: Asked) => {
        const at = heard.findIndex(
          ({ type, listener }) => type === asked[0] && listener === asked[1],
        );
        heard = heard.filter((_, index) => index !== at);
        remove(...asked);
      },
    );
  }
  return { left: () => heard.map(({ type }) => type) };
}
