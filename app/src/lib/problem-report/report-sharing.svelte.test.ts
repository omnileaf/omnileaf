import { expect, test } from "vitest";

import type {
  IpcError,
  ReportTime,
  SentProblemReport,
} from "#lib/ipc/bindings.ts";

import {
  ReportSharing,
  reportTimeOf,
  type ShareBackend,
  type Shared,
} from "./report-sharing.svelte";

const NOW: ReportTime = { day: 20_742, secondOfDay: 52_007 };

const SENT: SentProblemReport = {
  code: "R-7K2M-QX9D",
  statusKey: "c3RhdHVz",
};

type Sending =
  | { status: "ok"; data: SentProblemReport }
  | { status: "error"; error: IpcError };

function sharingWith(sending: Sending = { status: "ok", data: SENT }) {
  const sentTo: (string | null)[] = [];
  const savedAt: ReportTime[] = [];
  const shared: Shared[] = [];
  const unused = () => Promise.reject(new Error("not this way"));
  const backend: ShareBackend = {
    sendProblemReport: (replyTo) => {
      sentTo.push(replyTo);
      return Promise.resolve(sending);
    },
    copyProblemReport: unused,
    openProblemReportIssue: unused,
    saveProblemReport: (at) => {
      savedAt.push(at);
      return Promise.resolve({
        status: "ok",
        data: { place: { kind: "appFiles" }, file: "report.txt" },
      });
    },
    saveProblemReportWithScreenshot: unused,
  };
  const sharing = new ReportSharing(
    backend,
    () => NOW,
    (way) => {
      shared.push(way);
    },
  );
  return { sharing, sentTo, shared, savedAt };
}

test("sends the report with the address typed for a reply", async () => {
  const { sharing, sentTo, shared } = sharingWith();
  sharing.replyTo = "  reader@example.org ";

  await sharing.share("send");

  expect([sentTo, shared]).toEqual([
    ["reader@example.org"],
    [{ way: "send", sent: SENT }],
  ]);
});

test("sends no address when none is typed", async () => {
  const { sharing, sentTo } = sharingWith();
  sharing.replyTo = "   ";

  await sharing.share("send");

  expect(sentTo).toEqual([null]);
});

test("says why sending failed and keeps it from counting as sent", async () => {
  const { sharing, shared } = sharingWith({
    status: "error",
    error: {
      code: "relayRateLimited",
      message: "too many reports were sent from this network",
    },
  });

  await sharing.share("send");

  expect([sharing.failure, shared]).toEqual([
    { way: "send", code: "relayRateLimited" },
    [],
  ]);
});

test("saves the report with the moment it is saved, so each gets a name of its own", async () => {
  const { sharing, savedAt } = sharingWith();

  await sharing.share("save");

  expect(savedAt).toEqual([NOW]);
});

test("reads the moment from the device's own clock, to the second", () => {
  expect(reportTimeOf(new Date(2026, 9, 16, 14, 25, 7))).toEqual({
    day: 20_742,
    secondOfDay: 14 * 3600 + 25 * 60 + 7,
  });
});
