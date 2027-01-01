import type { Attachment } from "svelte/attachments";
import { afterEach, describe, expect, test } from "vitest";

import {
  marksGroupedGround,
  marksHeroBar,
  marksPicking,
  marksPickingBar,
} from "./page-marks";

const PAGE_MARKS = [
  ["a grouped ground", marksGroupedGround, "data-holds-grouped-ground"],
  ["a hero bar", marksHeroBar, "data-holds-hero-bar"],
  ["picking", marksPicking, "data-holds-picking"],
] as const;

function pageWith(holder: Element): HTMLElement {
  const main = document.createElement("main");
  main.append(holder);
  document.body.append(main);
  return main;
}

function attach(marks: Attachment, holder: Element): () => void {
  const release = marks(holder);
  return typeof release === "function" ? release : () => undefined;
}

afterEach(() => {
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-holds-picking-bar");
});

describe.each(PAGE_MARKS)("while a page holds %s", (_, marks, mark) => {
  test("marks the page's own main until it lets go", () => {
    const holder = document.createElement("div");
    const page = pageWith(holder);

    const release = attach(marks, holder);
    const whileHeld = page.hasAttribute(mark);
    release();

    expect({ whileHeld, afterwards: page.hasAttribute(mark) }).toEqual({
      whileHeld: true,
      afterwards: false,
    });
  });

  test("keeps the mark while a second holder on the same page still holds it", () => {
    const first = document.createElement("div");
    const second = document.createElement("div");
    const page = pageWith(first);
    page.append(second);

    const releaseFirst = attach(marks, first);
    const releaseSecond = attach(marks, second);
    releaseFirst();
    const whileSecondHolds = page.hasAttribute(mark);
    releaseSecond();

    expect({ whileSecondHolds, afterwards: page.hasAttribute(mark) }).toEqual({
      whileSecondHolds: true,
      afterwards: false,
    });
  });

  test("leaves another page's mark alone", () => {
    const leaving = document.createElement("div");
    const arriving = document.createElement("div");
    const leavingPage = pageWith(leaving);
    const arrivingPage = pageWith(arriving);

    const releaseLeaving = attach(marks, leaving);
    const releaseArriving = attach(marks, arriving);
    releaseLeaving();

    expect({
      leaving: leavingPage.hasAttribute(mark),
      arriving: arrivingPage.hasAttribute(mark),
    }).toEqual({ leaving: false, arriving: true });
    releaseArriving();
  });

  test("marks nothing for a holder outside any page", () => {
    const holder = document.createElement("div");
    document.body.append(holder);

    const release = attach(marks, holder);

    expect(document.querySelectorAll(`[${mark}]`)).toHaveLength(0);
    release();
  });
});

describe("while a page holds a picking bar", () => {
  const root = document.documentElement;

  interface BarMarks {
    readonly isBar: boolean;
    readonly isRootMarked: boolean;
  }

  function barMarksOf(bar: Element): BarMarks {
    return {
      isBar: bar.hasAttribute("data-picking-bar"),
      isRootMarked: root.hasAttribute("data-holds-picking-bar"),
    };
  }

  test("names the bar and marks the root until the bar goes", () => {
    const bar = document.createElement("div");
    pageWith(bar);

    const release = attach(marksPickingBar, bar);
    const whileShown = barMarksOf(bar);
    release();

    expect({ whileShown, afterwards: barMarksOf(bar) }).toEqual({
      whileShown: { isBar: true, isRootMarked: true },
      afterwards: { isBar: false, isRootMarked: false },
    });
  });

  test("keeps the root marked while another page's bar is still shown", () => {
    const leaving = document.createElement("div");
    const arriving = document.createElement("div");
    pageWith(leaving);
    pageWith(arriving);

    const releaseLeaving = attach(marksPickingBar, leaving);
    const releaseArriving = attach(marksPickingBar, arriving);
    releaseLeaving();
    const whileArrivingShows = {
      leaving: barMarksOf(leaving),
      arriving: barMarksOf(arriving),
    };
    releaseArriving();

    expect({ whileArrivingShows, afterwards: barMarksOf(arriving) }).toEqual({
      whileArrivingShows: {
        leaving: { isBar: false, isRootMarked: true },
        arriving: { isBar: true, isRootMarked: true },
      },
      afterwards: { isBar: false, isRootMarked: false },
    });
  });

  test("names a bar outside any page but leaves the root alone", () => {
    const bar = document.createElement("div");
    document.body.append(bar);

    const release = attach(marksPickingBar, bar);
    const whileShown = barMarksOf(bar);
    release();

    expect({ whileShown, afterwards: barMarksOf(bar) }).toEqual({
      whileShown: { isBar: true, isRootMarked: false },
      afterwards: { isBar: false, isRootMarked: false },
    });
  });
});
