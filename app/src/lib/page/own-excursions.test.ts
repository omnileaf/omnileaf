import { expect, test } from "vitest";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";

import {
  leavingTheApp,
  leavingToLookFor,
  ownExcursions,
} from "./own-excursions";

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

test("comes back to the folder that was looked for, whatever the picker answered", async () => {
  const folder = "5a4d1e00-0000-4000-8002-000000000002" as LibraryFolder["id"];
  let cancel: (picked: null) => void = () => undefined;
  const pick = () =>
    new Promise<null>((resolve) => {
      cancel = resolve;
    });
  const find = leavingToLookFor<[LibraryFolder["id"]], Promise<null>>(
    pick,
    (id) => id,
  );

  const finding = find(folder);
  ownExcursions.hidden();
  const returned = ownExcursions.returned();
  cancel(null);
  await finding;

  expect([...(returned?.folders ?? [])]).toEqual([folder]);
});
