import "../../app.css";

import { beforeEach, expect, onTestFinished, test } from "vitest";

import type { OnNavigate } from "$app/navigation";
import { resolve } from "$app/paths";
import { READER_ROUTE_ID } from "#lib/reader/reader-route.ts";

import { BookLift, COVER_LETS_GO, COVER_LIFTS } from "./book-lift.ts";

const BOOK = "one";
const BUSY_MS = 150;

beforeEach(() => {
  document.documentElement.dataset.platform = "android";
});

function opening(): OnNavigate {
  return {
    type: "goto",
    shallow: false,
    from: null,
    to: {
      params: { book: BOOK },
      route: { id: READER_ROUTE_ID },
      url: new URL(resolve("/read/[book]", { book: BOOK }), location.href),
      scroll: null,
    },
    willUnload: false,
    complete: Promise.resolve(),
  };
}

async function screenWithCover(): Promise<HTMLElement> {
  const canvas = document.createElement("canvas");
  canvas.width = 60;
  canvas.height = 90;
  const screen = document.createElement("main");
  screen.innerHTML = `<a href="${resolve("/read/[book]", { book: BOOK })}" style="position: fixed; inset: 40px auto auto 40px"><span class="overflow-hidden" style="display: block; width: 60px; height: 90px"><img data-cover-art alt="" /></span></a>`;
  document.body.append(screen);
  onTestFinished(() => {
    screen.remove();
  });
  const image = screen.querySelector("img");
  if (image !== null) {
    image.src = canvas.toDataURL();
    await image.decode();
  }
  return screen;
}

function place(): HTMLElement {
  const element = document.createElement("div");
  element.style.cssText = "position: fixed; inset: 0";
  document.body.append(element);
  onTestFinished(() => {
    element.remove();
  });
  return element;
}

/** Keeps the page from hearing that its animations began, as it is while a book's first page is made ready. */
function stayBusyOnceDrawn(): Promise<void> {
  return new Promise((done) => {
    requestAnimationFrame(() => {
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        let now = performance.now();
        const freeAt = now + BUSY_MS;
        while (now < freeAt) {
          now = performance.now();
        }
        done();
      };
      port2.postMessage(undefined);
    });
  });
}

function motion(name: string): Animation | undefined {
  return document.getAnimations().find(({ id }) => id === name);
}

const lifts = (): Animation | undefined => motion(COVER_LIFTS);

test("goes on growing a cover where it was when the reader takes it over", async () => {
  const lift = new BookLift();
  onTestFinished(() => {
    lift.stop();
  });
  lift.open(await screenWithCover(), opening());
  const openingScreen = place();
  const reader = place();
  lift.holds(openingScreen);
  await stayBusyOnceDrawn();
  const began = lifts()?.startTime;

  lift.holds(reader);
  lift.pageShown();

  expect(began).toEqual(expect.any(Number));
  await lifts()?.ready;
  expect(reader.querySelector("[data-lifted-cover]")).not.toBeNull();
  expect(lifts()?.startTime).toBe(began);
});

test("lets go of a cover in the reader when the page was there before the reader held it", async () => {
  const lift = new BookLift();
  onTestFinished(() => {
    lift.stop();
  });
  lift.open(await screenWithCover(), opening());
  const openingScreen = place();
  const reader = place();
  lift.holds(openingScreen);
  openingScreen.remove();

  expect(lift.pageShown()).toBe(true);
  lift.holds(reader);

  const letsGo = motion(COVER_LETS_GO);
  expect(letsGo).toBeDefined();
  await expect
    .poll(() => reader.querySelector("[data-lifted-cover]"))
    .toBeNull();
  expect(lift.isLifting).toBe(false);
});
