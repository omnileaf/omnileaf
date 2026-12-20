import { expect, test } from "vitest";

import {
  ANDROID_PHONE_SWIPES,
  MARKING_SWIPES,
  SwipeActionsSetting,
  swipeChoicesOn,
} from "./swipe-actions.svelte";

function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

test("marks a book read with a swipe toward the end, and does nothing the other way, until chosen otherwise", () => {
  const setting = new SwipeActionsSetting(memoryStore());

  expect([
    setting.actionFor("towardEnd", MARKING_SWIPES),
    setting.actionFor("towardStart", MARKING_SWIPES),
  ]).toEqual(["markRead", "nothing"]);
});

test("bookmarks a book with a swipe toward the start on an Android phone, and marks it read the other way, until chosen otherwise", () => {
  const setting = new SwipeActionsSetting(memoryStore());

  expect([
    setting.actionFor("towardEnd", ANDROID_PHONE_SWIPES),
    setting.actionFor("towardStart", ANDROID_PHONE_SWIPES),
  ]).toEqual(["markRead", "bookmark"]);
});

test("offers Bookmark first only on an Android phone", () => {
  const offered = [
    swipeChoicesOn("android"),
    swipeChoicesOn("ios"),
    swipeChoicesOn(undefined),
  ].map((choices) => choices.actions);

  expect(offered).toEqual([
    ["bookmark", "markRead", "nothing"],
    ["markRead", "nothing"],
    ["markRead", "nothing"],
  ]);
});

test("remembers what each way of swiping does", () => {
  const store = memoryStore();

  const chosen = new SwipeActionsSetting(store);
  chosen.choose("towardEnd", "nothing");
  chosen.choose("towardStart", "markRead");
  const remembered = new SwipeActionsSetting(store);

  expect([
    remembered.actionFor("towardEnd", MARKING_SWIPES),
    remembered.actionFor("towardStart", MARKING_SWIPES),
  ]).toEqual(["nothing", "markRead"]);
});

test("keeps Nothing for a swipe toward the start chosen before Bookmark was offered", () => {
  const store = memoryStore();
  store.setItem("omnileaf.swipeTowardStart", "nothing");

  expect(
    new SwipeActionsSetting(store).actionFor(
      "towardStart",
      ANDROID_PHONE_SWIPES,
    ),
  ).toBe("nothing");
});

test("keeps every choice stored before Bookmark was offered, on either side", () => {
  const store = memoryStore();
  store.setItem("omnileaf.swipeTowardEnd", "nothing");
  store.setItem("omnileaf.swipeTowardStart", "markRead");

  const setting = new SwipeActionsSetting(store);

  expect([
    setting.actionFor("towardEnd", ANDROID_PHONE_SWIPES),
    setting.actionFor("towardStart", ANDROID_PHONE_SWIPES),
  ]).toEqual(["nothing", "markRead"]);
});

test("remembers Bookmark on an Android phone", () => {
  const store = memoryStore();

  new SwipeActionsSetting(store).choose("towardEnd", "bookmark");

  expect(
    new SwipeActionsSetting(store).actionFor("towardEnd", ANDROID_PHONE_SWIPES),
  ).toBe("bookmark");
});

test("keeps the usual action where the stored one isn't offered", () => {
  const store = memoryStore();
  store.setItem("omnileaf.swipeTowardStart", "bookmark");

  expect(
    new SwipeActionsSetting(store).actionFor("towardStart", MARKING_SWIPES),
  ).toBe("nothing");
});

test("keeps the usual action when what was stored isn't one", () => {
  const store = memoryStore();
  store.setItem("omnileaf.swipeTowardEnd", "delete");

  expect(
    new SwipeActionsSetting(store).actionFor("towardEnd", MARKING_SWIPES),
  ).toBe("markRead");
});
