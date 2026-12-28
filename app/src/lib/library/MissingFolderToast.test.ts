import { afterEach, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { FolderProblem, MissingFolder } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import MissingFolderToastHarness from "./MissingFolderToastHarness.svelte";

afterEach(() => {
  delete document.documentElement.dataset.platform;
  document.body.replaceChildren();
});

function comics(kind: "driveDisconnected" | "lostAccess" | "missing") {
  return {
    folder: {
      id: "5a4d1e00-0000-4000-8002-000000000002",
      kind: "linked",
      name: "Comics",
      location: "Internal storage › Comics",
      isAvailable: false,
    },
    problem: { kind } satisfies FolderProblem,
    hiddenSeries: 41,
    isShownAnyway: false,
  } as MissingFolder;
}

test("keeps the focus on the action in its place, which does the new one's work, when the folder's cause changes", async () => {
  followCorePlatform("android");
  const asked: string[] = [];
  const props = {
    isStillFailing: false,
    toast: {
      dismiss: () => undefined,
      lapse: () => undefined,
      keep: () => undefined,
    },
    handlers: {
      showAnyway: () => asked.push("showAnyway"),
      hide: () => asked.push("hide"),
      find: () => asked.push("find"),
      unlink: () => asked.push("unlink"),
      signIn: () => asked.push("signIn"),
      tryAgain: () => asked.push("tryAgain"),
      showFolder: () => asked.push("showFolder"),
    },
  };
  const toast = await render(MissingFolderToastHarness, {
    props: { ...props, missing: comics("driveDisconnected") },
  });
  const showAnyway = page.getByRole("button", { name: "Show them anyway" });
  (showAnyway.element() as HTMLElement).focus();

  await toast.rerender({ ...props, missing: comics("lostAccess") });
  const chooseAgain = page.getByRole("button", { name: "Choose it again" });
  await expect.element(chooseAgain).toHaveFocus();
  await chooseAgain.click();

  expect(asked).toEqual(["find"]);
});
