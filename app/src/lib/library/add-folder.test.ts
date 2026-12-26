import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";

import {
  addFolderKeepingResult,
  addFolderOnce,
  linkFolder,
} from "./add-folder";

afterEach(() => {
  clearMocks();
});

function asked(): { command: string; args: unknown }[] {
  const calls: { command: string; args: unknown }[] = [];
  mockIPC((command, args) => {
    calls.push({ command, args });
    return { scan: 1, failure: null };
  });
  return calls;
}

test("asks the core to keep how an add from a page ended", async () => {
  const calls = asked();

  await addFolderKeepingResult();

  expect(calls).toEqual([
    {
      command: "add_library_folder",
      args: { kept: "untilForgotten", linkedBefore: null },
    },
  ]);
});

test("asks the core to keep nothing of an add no page waits for", async () => {
  const calls = asked();

  await addFolderOnce();
  await linkFolder("/media/Sample Comics")();

  expect(calls).toEqual([
    {
      command: "add_library_folder",
      args: { kept: "never", linkedBefore: null },
    },
    {
      command: "link_library_folder",
      args: { folder: "/media/Sample Comics", kept: "never" },
    },
  ]);
});
