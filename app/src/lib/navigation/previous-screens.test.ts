import { afterEach, expect, test, vi } from "vitest";

import { areaStyle, PreviousScreens, showCopy } from "./previous-screens";

function screenSaying(text: string): HTMLElement {
  const screen = document.createElement("main");
  screen.textContent = text;
  return screen;
}

afterEach(() => {
  vi.useRealTimers();
});

test("copies a leaving screen only once the task that left it has ended", () => {
  vi.useFakeTimers();
  const screens = new PreviousScreens(() => false);
  const screen = screenSaying("Series");
  const copied = vi.spyOn(screen.firstChild as Text, "cloneNode");

  screens.keepAfterThisTask("/series/1", screen);

  expect(copied).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(copied).toHaveBeenCalledOnce();
  expect(screens.of("/series/1")?.content.textContent).toBe("Series");
});

test("copies a leaving screen at once when its copy is asked for first", () => {
  vi.useFakeTimers();
  const screens = new PreviousScreens(() => false);
  const screen = screenSaying("Series");
  const copied = vi.spyOn(screen.firstChild as Text, "cloneNode");
  screens.keepAfterThisTask("/series/1", screen);

  const copy = screens.leftFrom("/series/1");
  vi.runAllTimers();

  expect(copy?.content.textContent).toBe("Series");
  expect(copied).toHaveBeenCalledOnce();
});

test("copies a leaving screen as it was before the next screen replaces it", () => {
  vi.useFakeTimers();
  const screens = new PreviousScreens(() => false);
  const screen = screenSaying("Series");
  screens.keepAfterThisTask("/series/1", screen);

  screens.takeWaiting();
  screen.textContent = "Reader";
  vi.runAllTimers();

  expect(screens.of("/series/1")?.content.textContent).toBe("Series");
});

test("keeps the screens a way back can lead to", () => {
  const screens = new PreviousScreens(() => false);
  screens.keep("/", screenSaying("Library"));
  screens.keep("/history", screenSaying("History"));

  screens.forgetAllBut(new Set(["/", "/history", "/series/1"]));

  expect(screens.of("/")?.content.textContent).toBe("Library");
  expect(screens.of("/history")?.content.textContent).toBe("History");
});

test("forgets the screens no way back leads to", () => {
  const screens = new PreviousScreens(() => false);
  screens.keep("/", screenSaying("Library"));
  screens.keep("/history", screenSaying("History"));
  screens.keep(
    "/settings/privacy/screenshot-mode",
    screenSaying("Screenshot mode"),
  );

  screens.forgetAllBut(new Set(["/", "/settings", "/settings/privacy"]));

  expect(screens.of("/")?.content.textContent).toBe("Library");
  expect(screens.of("/history")).toBeUndefined();
  expect(screens.of("/settings/privacy/screenshot-mode")).toBeUndefined();
});

test("shows no copy of a screen that would not come back as it was copied", () => {
  const screens = new PreviousScreens(
    () => false,
    (pathname) => pathname !== "/",
  );
  screens.keep("/", screenSaying("Library"));
  screens.keep("/history", screenSaying("History"));
  screens.landOn("/");

  const shown = [screens.of("/"), screens.landedOn("/")];

  expect(shown).toEqual([undefined, undefined]);
  expect(screens.of("/history")?.content.textContent).toBe("History");
});

test("keeps, after a stay away, only the screens a way back leads to that come back as they were left", () => {
  const screens = new PreviousScreens(
    () => false,
    () => true,
    (pathname) => pathname === "/",
  );
  screens.keep("/", screenSaying("Library"));
  screens.keep("/history", screenSaying("History"));
  screens.keep("/series/1", screenSaying("Series"));

  screens.forgetAllButAsLeft(new Set(["/", "/history"]));

  expect([
    screens.of("/")?.content.textContent,
    screens.of("/history"),
    screens.of("/series/1"),
  ]).toEqual(["Library", undefined, undefined]);
});

test("keeps nothing after a stay away when no screen comes back as it was left", () => {
  const screens = new PreviousScreens(() => false);
  screens.keep("/", screenSaying("Library"));

  screens.forgetAllButAsLeft(new Set(["/"]));

  expect(screens.of("/")).toBeUndefined();
});

test("forgets every screen once it would show out of date", () => {
  const screens = new PreviousScreens(() => false);
  screens.keep("/settings", screenSaying("Settings"));

  screens.forgetAll();

  expect(screens.of("/settings")).toBeUndefined();
});

test("lands on the screen it kept once the swipe's navigation arrives there", () => {
  const screens = new PreviousScreens(() => false);
  screens.keep("/series/1", screenSaying("Series"));
  screens.landOn("/series/1");

  const landed = screens.landedOn("/series/1");

  expect(landed?.content.textContent).toBe("Series");
});

test("lands nowhere later once the swipe's navigation went nowhere", () => {
  const screens = new PreviousScreens(() => false);
  screens.keep("/series/1", screenSaying("Series"));
  screens.landOn("/series/1");
  screens.cancelLanding();

  const landed = screens.landedOn("/series/1");

  expect(landed).toBeUndefined();
});

test("refuses a copy made with real content once screenshot mode is on", () => {
  let usesStandIns = false;
  const screens = new PreviousScreens(() => usesStandIns);
  screens.keep("/", screenSaying("Library"));

  usesStandIns = true;

  expect(screens.of("/")).toBeUndefined();
});

test("refuses a copy made with stand-ins once screenshot mode is off", () => {
  let usesStandIns = true;
  const screens = new PreviousScreens(() => usesStandIns);
  screens.keep("/", screenSaying("Library"));

  usesStandIns = false;

  expect(screens.of("/")).toBeUndefined();
});

test("lands on no copy made in the other mode", () => {
  let usesStandIns = false;
  const screens = new PreviousScreens(() => usesStandIns);
  screens.keep("/series/1", screenSaying("Series"));
  screens.landOn("/series/1");

  usesStandIns = true;

  expect(screens.landedOn("/series/1")).toBeUndefined();
});

test("keeps a copy for the mode it was made in", () => {
  const screens = new PreviousScreens(() => true);
  screens.keep("/", screenSaying("Library"));

  expect(screens.of("/")?.content.textContent).toBe("Library");
});

test("tells a copy made in the other mode is no longer current, though it was forgotten", () => {
  let usesStandIns = false;
  const screens = new PreviousScreens(() => usesStandIns);
  screens.keep("/", screenSaying("Library"));
  const copy = screens.of("/");
  screens.forgetAll();

  const whileSame = copy !== undefined && screens.isCurrent(copy);
  usesStandIns = true;
  const afterChange = copy !== undefined && screens.isCurrent(copy);

  expect([whileSame, afterChange]).toEqual([true, false]);
});

test("places a layer over the area a screen took", () => {
  const layer = document.createElement("div");

  layer.setAttribute(
    "style",
    areaStyle({ left: 1, top: 2, width: 30, height: 40 }),
  );

  expect([
    layer.style.left,
    layer.style.top,
    layer.style.width,
    layer.style.height,
  ]).toEqual(["1px", "2px", "30px", "40px"]);
});

test("still hands over the screen just left that would not come back as it was copied", () => {
  const screens = new PreviousScreens(
    () => false,
    (pathname) => pathname !== "/",
  );
  screens.keep("/", screenSaying("Library"));

  expect(screens.leftFrom("/")?.content.textContent).toBe("Library");
});

test("leaves a copy where another layer took it when its first layer goes", () => {
  const screens = new PreviousScreens(() => false);
  screens.keep("/", screenSaying("Library"));
  const copy = screens.leftFrom("/");
  if (copy === undefined) {
    throw new Error("no copy kept");
  }
  const first = document.createElement("div");
  const second = document.createElement("div");
  const removeFirst = showCopy(copy)(first);
  showCopy(copy)(second);

  if (typeof removeFirst === "function") {
    removeFirst();
  }

  expect(copy.content.parentElement).toBe(second);
});

test("says which screen a back swipe is landing on until it has landed", () => {
  const screens = new PreviousScreens(() => false);
  screens.landOn("/");

  expect(screens.isLandingOn("/")).toBe(true);
  expect(screens.isLandingOn("/history")).toBe(false);

  screens.landedOn("/");

  expect(screens.isLandingOn("/")).toBe(false);
});

function appFrameAround(screen: HTMLElement): HTMLElement {
  const frame = document.createElement("div");
  frame.className = "app-frame";
  const navigation = document.createElement("nav");
  navigation.dataset.appNavigation = "";
  navigation.id = "tabs";
  navigation.textContent = "Library";
  frame.append(screen, navigation);
  return frame;
}

test("keeps the app's frame with a screen left for a page that has none", () => {
  const screens = new PreviousScreens(() => false);
  const screen = screenSaying("Series");

  screens.keep("/series/1", screen, appFrameAround(screen));

  const frame = screens.of("/series/1")?.frame;
  expect(frame?.className).toBe("app-frame");
  expect(frame?.navigation?.textContent).toBe("Library");
  expect(frame?.navigation?.id).toBe("");
});

test("keeps no frame with a screen left for another inside it", () => {
  const screens = new PreviousScreens(() => false);

  screens.keep("/series/1", screenSaying("Series"));

  expect(screens.of("/series/1")?.frame).toBeUndefined();
});

test("shows a screen copied as it stands with each of its parts scrolled as it was", () => {
  const screens = new PreviousScreens(() => false);
  const screen = document.createElement("main");
  screen.dataset.theme = "dark";
  screen.innerHTML =
    '<p>Bar</p><div style="height: 100px; overflow: auto"><div style="height: 900px"></div></div>';
  const holder = document.createElement("div");
  document.body.append(screen, holder);
  screen.children[1]?.scrollTo({ top: 300 });

  const detach = showCopy(screens.asItStands(screen))(holder);

  const shown = holder.firstElementChild;
  expect(shown?.getAttribute("data-theme")).toBe("dark");
  expect(shown?.children[1]?.scrollTop).toBe(300);
  detach?.();
  screen.remove();
  holder.remove();
});
