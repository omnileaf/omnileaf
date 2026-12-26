import { CircleCheck } from "@lucide/svelte";
import { afterEach, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import type { Platform } from "#lib/ipc/bindings.ts";

import { clearToasts } from "../../../tests/components/clear-toasts";
import "../../app.css";

import { Notices, UNDO_WINDOW_MS, type UndoOffer } from "./notices";
import { NEW_UNDO_RULES, type UndoRules } from "./undo-setting.svelte";
import Toasts from "./Toasts.svelte";

const REMOVED = "Removed Sample Series 07";
const FILES_KEPT = "Its files stay on the SD card.";

const PHONE = { width: 390, height: 844 };

const placed: HTMLElement[] = [];

afterEach(async () => {
  delete document.documentElement.dataset.platform;
  for (const element of placed.splice(0)) {
    element.remove();
  }
  await clearToasts();
});

function placeButtonOnPage(): HTMLButtonElement {
  const button = document.createElement("button");
  document.body.append(button);
  placed.push(button);
  return button;
}

function pressKey(init: KeyboardEventInit): void {
  document.body.dispatchEvent(
    new KeyboardEvent("keydown", { bubbles: true, ...init }),
  );
}

async function offerUndo(
  platform: Platform = "linux",
  rules: UndoRules = NEW_UNDO_RULES,
) {
  const notices = new Notices(() => rules);
  await render(Toasts, { notices, platform, theme: "light" });
  let timesUndone = 0;
  notices.offerUndo({
    title: REMOVED,
    body: FILES_KEPT,
    undo: () => {
      timesUndone += 1;
    },
  });
  const offer = page.getByRole("listitem").filter({ hasText: REMOVED });
  await expect.element(offer).toBeVisible();
  return {
    notices,
    offer,
    undoButton: page.getByRole("button", { name: "Undo" }),
    timesUndone: () => timesUndone,
  };
}

test("offers to undo a removal, naming the shortcut", async () => {
  const { offer, undoButton } = await offerUndo();

  await expect.element(undoButton).toBeVisible();
  await expect
    .element(offer)
    .toHaveTextContent(`${REMOVED} ${FILES_KEPT} Undo Ctrl Z`);
  await expect.element(offer).toHaveAttribute("aria-live", "polite");
});

test("undoes from the Undo button and puts the offer away", async () => {
  const { offer, undoButton, timesUndone } = await offerUndo();

  await undoButton.click();

  expect(timesUndone()).toBe(1);
  await expect.element(offer).not.toBeInTheDocument();
});

test("undoes with Ctrl Z", async () => {
  const { offer, timesUndone } = await offerUndo();

  await userEvent.keyboard("{Control>}z{/Control}");

  expect(timesUndone()).toBe(1);
  await expect.element(offer).not.toBeInTheDocument();
});

test("undoes with Command Z on macOS", async () => {
  const { offer, timesUndone } = await offerUndo("macos");

  await userEvent.keyboard("{Meta>}z{/Meta}");

  expect(timesUndone()).toBe(1);
  await expect.element(offer).not.toBeInTheDocument();
});

test("names Command Z on macOS", async () => {
  const { offer, undoButton } = await offerUndo("macos");

  await expect
    .element(offer)
    .toHaveTextContent(`${REMOVED} ${FILES_KEPT} Undo ⌘ Z`);
  await expect
    .element(undoButton)
    .toHaveAttribute("aria-keyshortcuts", "Meta+Z");
});

test("undoes with Ctrl Z on a keyboard whose Z key types another script", async () => {
  const { timesUndone } = await offerUndo();

  pressKey({ key: "я", code: "KeyZ", ctrlKey: true });

  expect(timesUndone()).toBe(1);
});

test("follows the printed Z on a Latin keyboard that moves it", async () => {
  const { timesUndone } = await offerUndo();

  pressKey({ key: "w", code: "KeyZ", ctrlKey: true });

  expect(timesUndone()).toBe(0);
});

test("undoes only once when Ctrl Z is pressed twice", async () => {
  const { timesUndone } = await offerUndo();

  await userEvent.keyboard("{Control>}z{/Control}");
  await userEvent.keyboard("{Control>}z{/Control}");

  expect(timesUndone()).toBe(1);
});

test.each(["Undo", "Dismiss"])(
  "returns focus to where it came from after %s",
  async (name) => {
    const origin = placeButtonOnPage();
    await offerUndo();
    origin.focus();
    page.getByRole("button", { name }).element().focus();

    await userEvent.keyboard("{Enter}");

    expect(document.activeElement).toBe(origin);
  },
);

test("returns focus to where it came from after Ctrl Z", async () => {
  const origin = placeButtonOnPage();
  await offerUndo();
  origin.focus();
  page.getByRole("button", { name: "Undo" }).element().focus();

  await userEvent.keyboard("{Control>}z{/Control}");

  expect(document.activeElement).toBe(origin);
});

test("leaves Ctrl Z to a text field", async () => {
  const field = document.createElement("input");
  document.body.append(field);
  const { undoButton, timesUndone } = await offerUndo();
  field.focus();

  await userEvent.keyboard("{Control>}z{/Control}");

  expect(timesUndone()).toBe(0);
  await expect.element(undoButton).toBeVisible();
  field.remove();
});

test("lets the offer lapse after a while without undoing", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { offer, timesUndone } = await offerUndo();

  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  await expect.element(offer).toHaveAttribute("data-removed", "true");
  expect(timesUndone()).toBe(0);
});

test("stops offering Ctrl Z once the offer has lapsed", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { notices, timesUndone } = await offerUndo();
  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  pressKey({ key: "z", code: "KeyZ", ctrlKey: true });

  expect(timesUndone()).toBe(0);
  expect(notices.undoOffer).toBeUndefined();
});

test("holds the offer while focus is on it", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { offer, undoButton } = await offerUndo();
  undoButton.element().focus();
  await expect.element(offer).toHaveAttribute("data-expanded", "true");

  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  await expect.element(offer).toHaveAttribute("data-removed", "false");
});

test("replaces an earlier offer with a newer one", async () => {
  const { notices, offer, timesUndone } = await offerUndo();
  let newerUndone = 0;

  notices.offerUndo({
    title: "Removed Sample Series 08",
    undo: () => {
      newerUndone += 1;
    },
  });
  await expect.element(offer).not.toBeInTheDocument();
  await userEvent.keyboard("{Control>}z{/Control}");

  expect(newerUndone).toBe(1);
  expect(timesUndone()).toBe(0);
});

test("shows the notice without Undo once Undo is turned off", async () => {
  const notices = new Notices(() => ({ ...NEW_UNDO_RULES, isOffered: false }));
  await render(Toasts, { notices, platform: "linux", theme: "light" });

  notices.offerUndo({
    title: REMOVED,
    body: FILES_KEPT,
    undo: () => undefined,
  });

  await expect
    .element(page.getByRole("listitem").filter({ hasText: REMOVED }))
    .toBeVisible();
  await expect
    .element(page.getByRole("button", { name: "Undo" }))
    .not.toBeInTheDocument();
  expect(notices.undoOffer).toBeUndefined();
});

test("keeps the offer for as long as chosen", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { offer } = await offerUndo("linux", {
    ...NEW_UNDO_RULES,
    windowSeconds: 30,
  });

  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await expect.element(offer).toHaveAttribute("data-removed", "false");
  vi.advanceTimersByTime(20_000);

  await expect.element(offer).toHaveAttribute("data-removed", "true");
});

test("lets the offer lapse with focus on it once holding is turned off", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { offer, undoButton } = await offerUndo("linux", {
    ...NEW_UNDO_RULES,
    holdsWhileHoveredOrFocused: false,
  });
  undoButton.element().focus();
  await expect.element(offer).toHaveAttribute("data-expanded", "true");

  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  await expect.element(offer).toHaveAttribute("data-removed", "true");
});

async function offerUndoThatCommits(rules: UndoRules = NEW_UNDO_RULES) {
  const notices = new Notices(() => rules);
  await render(Toasts, { notices, platform: "linux", theme: "light" });
  const counts = { undone: 0, committed: 0 };
  notices.offerUndo({
    title: REMOVED,
    undo: () => {
      counts.undone += 1;
    },
    commit: () => {
      counts.committed += 1;
    },
  });
  return { notices, counts };
}

test("commits the change once its offer lapses", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { counts } = await offerUndoThatCommits();
  expect(counts.committed).toBe(0);

  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await Promise.resolve();

  expect(counts.committed).toBe(1);
});

test("never commits a change that was undone", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { notices, counts } = await offerUndoThatCommits();

  notices.undo();
  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  expect(counts).toEqual({ undone: 1, committed: 0 });
});

test("commits an earlier change once a newer offer takes its place", async () => {
  const { notices, counts } = await offerUndoThatCommits();

  notices.offerUndo({
    title: "Removed Sample Series 08",
    undo: () => undefined,
  });

  await Promise.resolve();

  expect(counts.committed).toBe(1);
});

test("commits the change at once while Undo is turned off", async () => {
  const { counts } = await offerUndoThatCommits({
    ...NEW_UNDO_RULES,
    isOffered: false,
  });

  expect(counts.committed).toBe(1);
});

test("never commits a change undone from its Undo button", async () => {
  const { counts } = await offerUndoThatCommits();

  await page.getByRole("button", { name: "Undo" }).click();

  expect(counts).toEqual({ undone: 1, committed: 0 });
});

async function offerUndoWithScreenReader(
  isScreenReaderOn: boolean,
  rules: UndoRules = NEW_UNDO_RULES,
) {
  const notices = new Notices(
    () => rules,
    undefined,
    undefined,
    () => Promise.resolve(isScreenReaderOn),
  );
  await render(Toasts, { notices, platform: "linux", theme: "light" });
  notices.offerUndo({ title: REMOVED, undo: () => undefined });
  const offer = page.getByRole("listitem").filter({ hasText: REMOVED });
  await expect.element(offer).toBeVisible();
  await Promise.resolve();
  return { notices, offer };
}

test("keeps the offer while a screen reader is on", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { offer, notices } = await offerUndoWithScreenReader(true);

  vi.advanceTimersByTime(UNDO_WINDOW_MS * 3);

  await expect.element(offer).toHaveAttribute("data-removed", "false");
  expect(notices.undoOffer).toBeDefined();
});

test("lets the offer lapse with a screen reader on when Undo does not wait for it", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { offer } = await offerUndoWithScreenReader(true, {
    ...NEW_UNDO_RULES,
    waitsForScreenReader: false,
  });

  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  await expect.element(offer).toHaveAttribute("data-removed", "true");
});

test("lets the offer lapse when no screen reader is on", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { offer } = await offerUndoWithScreenReader(false);

  vi.advanceTimersByTime(UNDO_WINDOW_MS);

  await expect.element(offer).toHaveAttribute("data-removed", "true");
});

/** Notices as an Android phone shows them, one at a time, each let in once `letGo` says the one before has gone. */
function oneAtATime() {
  const leaving: (() => void)[] = [];
  let isHidden = false;
  const listeners: (() => void)[] = [];
  const notices = new Notices(undefined, "infoBars", true, undefined, {
    isHidden: () => isHidden,
    onChange: (listener) => {
      listeners.push(listener);
    },
  });
  const stopWaiting = notices.waitForExits(
    () =>
      new Promise((gone) => {
        leaving.push(gone);
      }),
  );
  const committed: string[] = [];
  const undone: string[] = [];
  const offer = (title: string): UndoOffer => ({
    title,
    undo: () => {
      undone.push(title);
    },
    commit: () => {
      committed.push(title);
    },
  });
  return {
    notices,
    stopWaiting,
    committed,
    undone,
    offer,
    hidePage: (hides: boolean) => {
      isHidden = hides;
      for (const listener of listeners) {
        listener();
      }
    },
    letGo: async () => {
      leaving.shift()?.();
      await settled();
    },
  };
}

async function settled(): Promise<void> {
  for (let turn = 0; turn < 3; turn += 1) {
    await Promise.resolve();
  }
}

async function twoOffersWhileOneLeaves() {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const queue = oneAtATime();
  queue.notices.offerUndo(queue.offer("first"));
  queue.notices.offerUndo(queue.offer("second"));
  queue.notices.offerUndo(queue.offer("third"));
  await settled();
  return queue;
}

test("shows each of two offers made while a notice is leaving, one after the other for its whole time", async () => {
  const { notices, committed, letGo } = await twoOffersWhileOneLeaves();
  expect(notices.onScreen).toHaveLength(0);
  expect(committed).toEqual(["first"]);

  for (const [shown, title] of [
    ["first", "second"],
    ["second", "third"],
  ]) {
    await letGo();
    expect(notices.onScreen).toHaveLength(1);
    vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
    await settled();
    expect(committed.at(-1)).toBe(shown);
    vi.advanceTimersByTime(1);
    await settled();
    expect(committed.at(-1)).toBe(title);
  }

  expect(committed).toEqual(["first", "second", "third"]);
});

test("lets an offer made while others wait their turn cut none of them short", async () => {
  const { notices, committed, offer, letGo } = await twoOffersWhileOneLeaves();
  await letGo();

  notices.offerUndo(offer("fourth"));
  await settled();

  expect(notices.onScreen).toHaveLength(1);
  expect(committed).toEqual(["first"]);
  for (let turn = 0; turn < 3; turn += 1) {
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    await letGo();
  }
  expect(committed).toEqual(["first", "second", "third", "fourth"]);
});

test("undoes the offer on screen and still shows the one waiting behind it", async () => {
  const { notices, committed, undone, letGo } = await twoOffersWhileOneLeaves();
  await letGo();

  notices.undo();
  await letGo();

  expect(undone).toEqual(["second"]);
  expect(notices.onScreen).toHaveLength(1);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await settled();
  expect(committed).toEqual(["first", "third"]);
});

test("undoes nothing from the keyboard while the offers made since wait unseen, and shows each", async () => {
  const { notices, committed, undone, letGo } = await twoOffersWhileOneLeaves();

  notices.undo();
  for (let turn = 0; turn < 2; turn += 1) {
    await letGo();
    vi.advanceTimersByTime(UNDO_WINDOW_MS);
    await settled();
  }

  expect(undone).toEqual([]);
  expect(committed).toEqual(["first", "second", "third"]);
});

test("lets no waiting offer in while the app is in the background, then shows it for its whole time", async () => {
  const { notices, committed, hidePage, letGo } =
    await twoOffersWhileOneLeaves();
  await letGo();

  hidePage(true);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await letGo();
  vi.advanceTimersByTime(UNDO_WINDOW_MS * 6);
  await settled();
  expect(notices.onScreen).toHaveLength(0);
  expect(committed).toEqual(["first", "second"]);

  hidePage(false);
  expect(notices.onScreen).toHaveLength(1);
  vi.advanceTimersByTime(UNDO_WINDOW_MS - 1);
  await settled();
  expect(committed).toEqual(["first", "second"]);
  vi.advanceTimersByTime(1);
  await settled();
  expect(committed).toEqual(["first", "second", "third"]);
});

test("waits for a notice still going when the app comes back before a waiting offer comes in", async () => {
  const { notices, hidePage, letGo } = await twoOffersWhileOneLeaves();

  hidePage(true);
  hidePage(false);
  expect(notices.onScreen).toHaveLength(0);
  await letGo();

  expect(notices.onScreen).toHaveLength(1);
});

test("keeps a plain notice behind the waiting offer while the app is in the background", async () => {
  const { notices, hidePage, letGo } = await twoOffersWhileOneLeaves();
  notices.show({ tone: "plain", icon: CircleCheck, title: "Ready" });

  hidePage(true);
  await letGo();

  expect(notices.onScreen).toHaveLength(0);
});

test("queues a notice made in the background behind the offer already waiting", async () => {
  const { notices, hidePage, letGo } = await twoOffersWhileOneLeaves();
  await letGo();
  const [second] = notices.onScreen;
  hidePage(true);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await letGo();

  notices.show({ tone: "warning", icon: CircleCheck, title: "Not undone" });
  expect(notices.onScreen).toHaveLength(0);

  hidePage(false);
  expect(notices.onScreen).toHaveLength(1);
  const [third] = notices.onScreen;
  expect(third).not.toBe(second);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await letGo();
  expect(notices.onScreen).toHaveLength(1);
  expect(notices.onScreen[0]).not.toBe(third);
  expect(notices.onScreen[0]?.politeness).toBe("assertive");
});

test("commits every waiting offer in turn once nothing tells when a notice has gone", async () => {
  const { committed, stopWaiting, letGo } = await twoOffersWhileOneLeaves();
  await letGo();
  stopWaiting();

  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await settled();

  expect(committed).toEqual(["first", "second", "third"]);
});

test("shows an offer that covers a waiting one in its place, and never the one it covers", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const { notices, committed, offer, letGo } = oneAtATime();
  const covered = offer("one folder");
  notices.offerUndo(offer("before"));
  notices.offerUndo(covered);
  notices.offerUndo({ ...offer("two folders"), inPlaceOf: covered });
  await letGo();

  vi.advanceTimersByTime(UNDO_WINDOW_MS);
  await letGo();

  expect(committed).toEqual(["before", "two folders"]);
  expect(notices.onScreen).toHaveLength(0);
});

/** Changes on an Android phone whose notices are held as they leave, so each test chooses when the next comes in. */
async function changesOnAPhone() {
  await page.viewport(PHONE.width, PHONE.height);
  document.documentElement.dataset.platform = "android";
  const notices = new Notices(undefined, "toasts", true);
  await render(Toasts, { notices, platform: "android", theme: "light" });
  const leaving: PromiseWithResolvers<undefined>[] = [];
  notices.waitForExits(() => {
    const exit = Promise.withResolvers<undefined>();
    leaving.push(exit);
    return exit.promise;
  });
  const committed: string[] = [];
  const undone: string[] = [];
  return {
    notices,
    committed,
    undone,
    change: (title: string) => {
      notices.offerUndo({
        title,
        undo: () => {
          undone.push(title);
        },
        commit: () => {
          committed.push(title);
        },
      });
    },
    letGo: async () => {
      leaving.shift()?.resolve(undefined);
      await settled();
    },
  };
}

async function undoButtonOf(title: string): Promise<HTMLElement> {
  const toast = page.getByRole("listitem").filter({ hasText: title });
  await expect.element(toast).toBeVisible();
  return toast.getByRole("button", { name: "Undo" }).element() as HTMLElement;
}

async function secondShownWithThirdWaiting() {
  const changes = await changesOnAPhone();
  changes.change("Change 1");
  await undoButtonOf("Change 1");
  changes.change("Change 2");
  changes.change("Change 3");
  await changes.letGo();
  return { ...changes, undoSecond: await undoButtonOf("Change 2") };
}

test("undoes the change its own notice names while another waits behind it", async () => {
  const { committed, undone, undoSecond } = await secondShownWithThirdWaiting();

  undoSecond.click();
  await settled();

  expect({ undone, committed }).toEqual({
    undone: ["Change 2"],
    committed: ["Change 1"],
  });
});

test("undoes one change when its Undo button is tapped twice, and still shows the next", async () => {
  const { committed, undone, letGo, undoSecond } =
    await secondShownWithThirdWaiting();

  undoSecond.click();
  undoSecond.click();
  await settled();
  undoSecond.click();
  await letGo();
  undoSecond.click();

  expect({ undone, committed }).toEqual({
    undone: ["Change 2"],
    committed: ["Change 1"],
  });
  (await undoButtonOf("Change 3")).click();
  expect(undone).toEqual(["Change 2", "Change 3"]);
});

test("undoes nothing from a notice that is leaving for a newer change", async () => {
  const { change, committed, undone, letGo } = await changesOnAPhone();
  change("Change 1");
  const undoFirst = await undoButtonOf("Change 1");
  change("Change 2");
  await settled();

  undoFirst.click();
  await letGo();
  undoFirst.click();
  await settled();

  expect({ undone, committed }).toEqual({
    undone: [],
    committed: ["Change 1"],
  });
  (await undoButtonOf("Change 2")).click();
  expect(undone).toEqual(["Change 2"]);
});

test("undoes nothing from an older notice still going as a newer one shows on a computer", async () => {
  const { notices, offer, undoButton, timesUndone } = await offerUndo();
  await expect.element(offer).toBeVisible();
  const undoFirst = undoButton.element() as HTMLElement;
  let newerUndone = 0;
  notices.offerUndo({
    title: "Removed Sample Series 08",
    undo: () => {
      newerUndone += 1;
    },
  });
  await settled();

  undoFirst.click();

  expect([timesUndone(), newerUndone]).toEqual([0, 0]);
  expect(notices.undoOffer?.title).toBe("Removed Sample Series 08");
});

test("commits a change whose place a newer one took even when that one is undone at once", async () => {
  const { notices, committed, undone, offer } = oneAtATime();
  notices.waitForExits(() => undefined);
  notices.offerUndo(offer("first"));
  notices.offerUndo(offer("second"));

  notices.undo();
  await settled();

  expect({ undone, committed }).toEqual({
    undone: ["second"],
    committed: ["first"],
  });
});

test("undoes nothing with Ctrl Z while the change just made waits for the notice before it to go", async () => {
  const { change, committed, undone, letGo } = await changesOnAPhone();
  change("Change 1");
  await undoButtonOf("Change 1");
  change("Change 2");
  await settled();

  pressKey({ key: "z", code: "KeyZ", ctrlKey: true });
  await letGo();

  expect({ undone, committed }).toEqual({
    undone: [],
    committed: ["Change 1"],
  });
  await undoButtonOf("Change 2");
  pressKey({ key: "z", code: "KeyZ", ctrlKey: true });
  expect(undone).toEqual(["Change 2"]);
});
