import { expect, test } from "vitest";

import { detailEditing, offersNameEditing } from "./name-editing";

const EDIT = () => undefined;

test("offers editing when the library keeps edits", () => {
  expect(
    detailEditing({ keepsEdits: true, usesStandIns: false }, EDIT),
  ).toEqual({ kind: "offered", onEdit: EDIT });
});

test("draws editing as coming soon when the library keeps no edits", () => {
  expect(
    detailEditing({ keepsEdits: false, usesStandIns: false }, EDIT),
  ).toEqual({ kind: "comingSoon" });
});

test("hides editing in Screenshot mode, whether or not edits are kept", () => {
  expect([
    detailEditing({ keepsEdits: true, usesStandIns: true }, EDIT),
    detailEditing({ keepsEdits: false, usesStandIns: true }, EDIT),
  ]).toEqual([{ kind: "hidden" }, { kind: "hidden" }]);
});

test("offers editing a name only while names show", () => {
  expect([offersNameEditing(false), offersNameEditing(true)]).toEqual([
    true,
    false,
  ]);
});
