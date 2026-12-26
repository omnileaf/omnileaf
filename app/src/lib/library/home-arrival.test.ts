import { expect, test } from "vitest";

import { m } from "#lib/paraglide/messages.js";
import { placeStandIn } from "#lib/screenshot-mode/stand-ins.ts";

import type { LibraryFolder } from "#lib/ipc/bindings.ts";

import {
  arrivalNotice,
  homeArrivalNotice,
  takeHomeArrival,
} from "./home-arrival";

const LOCATION = "/media/Sample Library";

const HOME: LibraryFolder = {
  id: "1" as LibraryFolder["id"],
  kind: "home",
  name: "Sample Library",
  location: LOCATION,
  isAvailable: true,
};

test("says the library moved, and where to", () => {
  const notice = arrivalNotice("moved", LOCATION);

  expect([notice?.tone, notice?.title, notice?.body]).toEqual([
    "plain",
    m.home_moved_title(),
    m.home_moved_body({ location: LOCATION }),
  ]);
});

test("warns that the library couldn't move and stays where it was", () => {
  const notice = arrivalNotice("moveFailed", LOCATION);

  expect([notice?.tone, notice?.title, notice?.body]).toEqual([
    "warning",
    m.home_move_failed_title(),
    m.home_move_failed_body({ location: LOCATION }),
  ]);
});

test("says why the library couldn't move to a drive none opens on", () => {
  const notice = arrivalNotice("driveUnfit", LOCATION);

  expect([notice?.tone, notice?.title, notice?.body, notice?.mayLapse]).toEqual(
    [
      "warning",
      "Couldn’t move your library",
      "Omnileaf can’t open a library on that drive. Choose a folder on this computer. Your library hasn’t changed.",
      undefined,
    ],
  );
});

test("says nothing when the home folder didn't move", () => {
  const notice = arrivalNotice(null, LOCATION);

  expect(notice).toBeUndefined();
});

test("says where the library moved to, from the home folder in the list", () => {
  const notice = homeArrivalNotice(
    "moved",
    { kind: "loaded", home: HOME, linked: [] },
    { platform: "linux", usesStandIns: false },
  );

  expect(notice?.body).toBe(m.home_moved_body({ location: LOCATION }));
});

test.each(["moved", "moveFailed"] as const)(
  "masks the home path in the %s arrival",
  (arrival) => {
    const notice = homeArrivalNotice(
      arrival,
      { kind: "loaded", home: HOME, linked: [] },
      { platform: "linux", usesStandIns: true },
    );

    expect(notice?.body).toBe(
      arrivalNotice(arrival, placeStandIn(LOCATION))?.body,
    );
    expect(notice?.body).not.toContain(LOCATION);
  },
);

test("says nothing while the home folder isn't known", () => {
  const notices = [
    homeArrivalNotice(
      "moved",
      { kind: "loading" },
      { platform: "linux", usesStandIns: false },
    ),
    homeArrivalNotice(
      "moveFailed",
      { kind: "failed" },
      { platform: "linux", usesStandIns: false },
    ),
  ];

  expect(notices).toEqual([undefined, undefined]);
});

test("hands over how the home arrived only the first time it's asked", () => {
  const taken = [takeHomeArrival("moved"), takeHomeArrival("moved")];

  expect(taken).toEqual(["moved", null]);
});

test("keeps the warning that the library couldn't move until it's closed", () => {
  expect(arrivalNotice("moveFailed", LOCATION)?.mayLapse).toBeUndefined();
});
