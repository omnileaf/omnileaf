import { expect, test, vi } from "vitest";

interface KitState {
  readonly navigating: { to: { url: URL } | null; type: string | null };
  arrive: PromiseWithResolvers<undefined>;
}

const kitState = vi.hoisted((): KitState => ({
  navigating: { to: null, type: null },
  arrive: Promise.withResolvers(),
}));

vi.mock("$app/navigation", () => ({
  goto: () => kitState.arrive.promise,
  onNavigate: () => undefined,
}));

vi.mock("$app/state", () => ({
  navigating: kitState.navigating,
  page: { url: new URL(location.href), state: {} },
}));

import { navigateTo } from "./navigate-to";
import { type LoadingPage, PageOpening, pageOpening } from "./page-opening";

function aPage(path: string): LoadingPage {
  return {
    url: new URL(path, "https://app.test"),
    params: {},
    route: { id: path },
  } as unknown as LoadingPage;
}

function opening() {
  const kit = {
    loading: undefined as LoadingPage | undefined,
    stays: 0,
    stepsBack: 0,
  };
  const pages = new PageOpening({
    loading: () => kit.loading,
    stayHere: (stayed) => {
      kit.stays += 1;
      stayed();
    },
    stepBack: () => {
      kit.stepsBack += 1;
    },
  });
  return { kit, pages };
}

test("has nothing to call off while no page is opening", () => {
  const { kit, pages } = opening();

  expect([pages.isUnderWay, pages.callOff(() => undefined)]).toEqual([
    false,
    false,
  ]);
  expect(kit.stays).toBe(0);
});

test("stays on the page shown when the page on its way is called off, and only once", () => {
  const { kit, pages } = opening();
  kit.loading = aPage("/series/1");

  const wasUnderWay = pages.isUnderWay;
  const answers = [
    pages.callOff(() => undefined),
    pages.callOff(() => undefined),
  ];

  expect(wasUnderWay).toBe(true);
  expect(answers).toEqual([true, false]);
  expect(kit.stays).toBe(1);
  expect(pages.isUnderWay).toBe(false);
});

test("calls off a page tapped after the one before it was called off", () => {
  const { kit, pages } = opening();
  kit.loading = aPage("/series/1");
  pages.callOff(() => undefined);

  kit.loading = aPage("/series/1");

  expect(pages.callOff(() => undefined)).toBe(true);
  expect(kit.stays).toBe(2);
});

test("tells a page that waits to open that it is called off, with no move to stay", () => {
  const { kit, pages } = opening();
  const told: string[] = [];
  const letGo = pages.hold(() => {
    told.push("first");
  });
  pages.hold(() => {
    told.push("second");
  });
  letGo();

  const answers = [
    pages.callOff(() => undefined),
    pages.callOff(() => undefined),
  ];

  expect(answers).toEqual([true, false]);
  expect(told).toEqual(["second"]);
  expect(kit.stays).toBe(0);
});

test("tells once the page is kept, whether it waited to open or was loading", () => {
  const { kit, pages } = opening();
  let kept = 0;
  const count = (): void => {
    kept += 1;
  };

  pages.callOff(count);
  pages.hold(() => undefined);
  pages.callOff(count);
  kit.loading = aPage("/series/1");
  pages.callOff(count);

  expect(kept).toBe(2);
});

test("steps back from a page that opened just as it was called off, and from no other", () => {
  const { kit, pages } = opening();
  const late = aPage("/series/1");
  pages.opened(late);
  kit.loading = late;
  pages.callOff(() => undefined);

  pages.opened(aPage("/series/1"));
  const beforeItOpened = kit.stepsBack;
  pages.opened(late);
  pages.opened(late);

  expect([beforeItOpened, kit.stepsBack]).toEqual([0, 1]);
});

test.each([
  { how: "adds a page", replace: false, isCounted: true },
  { how: "takes the place of the page shown", replace: true, isCounted: false },
])(
  "counts a page as opening when its move $how: $isCounted",
  async ({ replace, isCounted }) => {
    kitState.arrive = Promise.withResolvers<undefined>();
    const move = navigateTo("/browse", { replace });
    kitState.navigating.to = { url: new URL("/browse", location.href) };
    kitState.navigating.type = "goto";

    const isUnderWay = pageOpening.isUnderWay;
    kitState.arrive.resolve(undefined);
    await move;
    kitState.navigating.to = null;

    expect(isUnderWay).toBe(isCounted);
  },
);
