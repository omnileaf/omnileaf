import { expect, test } from "vitest";

import {
  chooseFailedNotice,
  exportedNotice,
  exportFailedNotice,
  restoreFailedNotice,
} from "./backup-notices.ts";

test("says what happened to an export", () => {
  expect(exportedNotice()).toMatchObject({
    tone: "plain",
    title: "Backup exported",
  });
  expect(exportFailedNotice()).toMatchObject({
    tone: "warning",
    title: "Couldn’t export the backup",
  });
});

test("tells a file that isn't a backup apart from a restore that failed", () => {
  for (const refused of ["invalidBackup", "tooLarge"]) {
    expect(chooseFailedNotice(refused).title).toBe(
      "That file isn’t an Omnileaf backup",
    );
  }
  for (const failed of ["readFailed", "busy", "unavailable"]) {
    expect(chooseFailedNotice(failed).title).toBe(
      "Couldn’t restore the backup. Nothing was changed.",
    );
  }
  expect(restoreFailedNotice("bookOpen").title).toBe(
    "Close the book you’re reading, then restore.",
  );
  expect(restoreFailedNotice("restoreFailed").title).toBe(
    "Couldn’t restore the backup. Nothing was changed.",
  );
});
