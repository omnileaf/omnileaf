import { expect, test } from "vitest";

import { leavingTheApp, ownExcursions } from "./own-excursions";

test("knows the app's own screen is open until the command that opened it answers", async () => {
  let answer: (value: string) => void = () => undefined;
  const pick = leavingTheApp(
    () =>
      new Promise<string>((resolve) => {
        answer = resolve;
      }),
  );

  const picking = pick();
  const whileOpen = ownExcursions.isOpen;
  answer("picked");
  await picking;

  expect([whileOpen, ownExcursions.isOpen]).toEqual([true, false]);
});

test("knows the app's own screen is closed when opening it failed", async () => {
  const pick = leavingTheApp(() => Promise.reject(new Error("no picker")));

  await pick().catch(() => undefined);

  expect(ownExcursions.isOpen).toBe(false);
});
