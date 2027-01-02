import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";

import "../../app.css";

import type { BackupWork, NotificationAccess } from "#lib/ipc/bindings.ts";
import { followCorePlatform } from "#lib/page/platform.ts";

import { percentFetched } from "./long-job.ts";
import LongJobHarness from "./LongJobHarness.svelte";
import { NotifyOffer } from "./notify-offer.svelte.ts";

const NOW = new Date("2026-12-20T16:45:00Z");
const PHONE = { width: 390, height: 844 };
const MEBIBYTE = 1024 * 1024;

beforeEach(async () => {
  followCorePlatform("android");
  await page.viewport(PHONE.width, PHONE.height);
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
  delete document.documentElement.dataset.platform;
});

function fetching(changed: Partial<BackupWork> = {}): BackupWork {
  return {
    id: 1,
    kind: { kind: "gettingFile", source: { kind: "file" } },
    stage: "gettingFile",
    beganAtMs: NOW.getTime(),
    fetched: null,
    outcome: null,
    settledAtLaunch: false,
    ...changed,
  };
}

const RESTORING: Partial<BackupWork> = {
  kind: { kind: "restoring", source: { kind: "file" }, previewed: null },
  stage: "restoring",
};

/** Lets this much time pass on both clocks and what it brought be drawn. */
async function pass(ms: number): Promise<void> {
  vi.advanceTimersByTime(ms);
  await Promise.resolve();
}

test("shows nothing before two seconds of work, then what runs", async () => {
  const screen = await render(LongJobHarness, { underWay: [fetching()] });
  const bar = screen.getByRole("progressbar");

  await pass(1_999);
  expect(bar.elements()).toEqual([]);
  expect(screen.getByRole("status").element().textContent.trim()).toBe("");
  await pass(1);

  await expect
    .element(screen.getByRole("status"))
    .toHaveTextContent("Getting the backup…");
  await expect
    .element(screen.getByRole("progressbar", { name: "Getting the backup" }))
    .toBeVisible();
});

test("counts from the end of the picking, however long a picker was open", async () => {
  const screen = await render(LongJobHarness, {
    underWay: [fetching({ stage: "picking" })],
  });
  await pass(60_000);
  await screen.rerender({ underWay: [fetching({ beganAtMs: Date.now() })] });
  await pass(1_999);
  const early = screen.getByRole("progressbar").elements().length;
  await pass(1);

  expect(early).toBe(0);
  await expect.element(screen.getByRole("progressbar")).toBeVisible();
});

test.each([300, 1_999, 5_000])(
  "a copy written %i ms, a picker left open a minute, then a quick write shows no bar",
  async (prepared) => {
    const saving = (stage: BackupWork["stage"], beganAtMs = Date.now()) =>
      fetching({ kind: { kind: "savingCopy" }, stage, beganAtMs });
    const screen = await render(LongJobHarness, {
      underWay: [saving("saving")],
    });
    const bar = screen.getByRole("progressbar");
    await pass(prepared);
    await screen.rerender({ underWay: [saving("picking", NOW.getTime())] });
    await pass(60_000);
    const whilePicking = bar.elements().length;
    await screen.rerender({ underWay: [saving("saving")] });
    await pass(1);

    expect({ whilePicking, afterwards: bar.elements().length }).toEqual({
      whilePicking: 0,
      afterwards: 0,
    });
  },
);

test("bytes that arrive do not start the two seconds again", async () => {
  const screen = await render(LongJobHarness, { underWay: [fetching()] });
  await pass(1_500);
  await screen.rerender({
    underWay: [fetching({ fetched: { bytes: 1, listedBytes: null } })],
  });
  await pass(500);

  await expect.element(screen.getByRole("progressbar")).toBeVisible();
});

test("a page opened during a fetch counts from when the list says its picker closed", async () => {
  const closedAtMs = NOW.getTime() - 500;
  const screen = await render(LongJobHarness, {
    underWay: [fetching({ beganAtMs: closedAtMs })],
  });
  const bar = screen.getByRole("progressbar");

  await pass(1_499);
  const early = bar.elements().length;
  await pass(1);

  expect(early).toBe(0);
  await expect.element(bar).toBeVisible();
});

test("shows work at once that ran long before its page was opened", async () => {
  const screen = await render(LongJobHarness, {
    underWay: [fetching({ beganAtMs: NOW.getTime() - 2_000 })],
  });

  await expect.element(screen.getByRole("progressbar")).toBeVisible();
});

test("waits two seconds again for the next work, and shows nothing once none runs", async () => {
  const screen = await render(LongJobHarness, { underWay: [fetching()] });
  await pass(2_000);
  await expect.element(screen.getByRole("progressbar")).toBeVisible();

  const next = fetching({ id: 2, beganAtMs: Date.now(), ...RESTORING });
  await screen.rerender({ underWay: [next] });
  const atFirst = screen.getByRole("progressbar").elements().length;
  await pass(2_000);
  await expect
    .element(screen.getByRole("progressbar", { name: "Restoring" }))
    .toBeVisible();
  await screen.rerender({ underWay: [] });

  expect(atFirst).toBe(0);
  expect(screen.getByRole("progressbar").elements()).toEqual([]);
});

test("the bar fills with the bytes and goes back to the moving band when more arrive than were listed", async () => {
  const at = async (fetched: BackupWork["fetched"]) => {
    await screen.rerender({
      underWay: [fetching({ beganAtMs: 0, fetched })],
    });
    return bar.element().getAttribute("aria-valuenow");
  };
  const screen = await render(LongJobHarness, {
    underWay: [fetching({ beganAtMs: 0 })],
  });
  const bar = screen.getByRole("progressbar");
  const listedBytes = 50 * MEBIBYTE;

  expect(bar.element().getAttribute("aria-valuenow")).toBeNull();
  expect(await at({ bytes: 0, listedBytes })).toBeNull();
  expect(await at({ bytes: 21 * MEBIBYTE, listedBytes })).toBe("42");
  expect(await at({ bytes: listedBytes, listedBytes })).toBe("100");
  expect(await at({ bytes: listedBytes + 1, listedBytes })).toBeNull();
  expect(await at({ bytes: 21 * MEBIBYTE, listedBytes: null })).toBeNull();
  expect(screen.container.textContent).not.toMatch(/\d/u);
});

test.each([
  ["nothing arrived", null],
  ["no size is listed", { bytes: 5, listedBytes: null }],
  ["the size listed is nothing", { bytes: 5, listedBytes: 0 }],
])("no end is known while %s", (_, fetched) => {
  expect(percentFetched(fetched)).toBeUndefined();
});

test("a stage is told once, however many bytes arrive in it", async () => {
  const screen = await render(LongJobHarness, {
    underWay: [fetching({ beganAtMs: 0 })],
  });
  const told: string[] = [];
  const status = screen.getByRole("status").element();
  const watching = new MutationObserver(() => {
    told.push(status.textContent.trim());
  });
  watching.observe(status, {
    childList: true,
    characterData: true,
    subtree: true,
  });

  for (const bytes of [1, 2, 3]) {
    await screen.rerender({
      underWay: [
        fetching({ beganAtMs: 0, fetched: { bytes, listedBytes: 4 } }),
      ],
    });
  }
  await screen.rerender({
    underWay: [fetching({ beganAtMs: 0, stage: "checking" })],
  });
  await vi.waitFor(() => {
    expect(told.length).toBeGreaterThan(0);
  });
  watching.disconnect();

  expect(told).toEqual(["Checking…"]);
});

test("Cancel stays with its focus while the file is checked, and gives it up", async () => {
  const onCancel = vi.fn();
  const screen = await render(LongJobHarness, {
    underWay: [fetching({ beganAtMs: 0 })],
    onCancel,
  });
  const cancel = screen.getByRole("button", { name: "Cancel" });
  cancel.element().focus();

  await screen.rerender({
    underWay: [fetching({ beganAtMs: 0, stage: "checking" })],
  });

  await expect
    .element(screen.getByRole("progressbar", { name: "Checking" }))
    .toBeVisible();
  await expect.element(cancel).toHaveFocus();
  await cancel.click();
  expect(onCancel).toHaveBeenCalledExactlyOnceWith(1);
});

test("Cancel gives up a file being fetched and nothing else", async () => {
  const onCancel = vi.fn();
  const screen = await render(LongJobHarness, {
    underWay: [fetching({ beganAtMs: 0 })],
    onCancel,
  });
  const cancel = screen.getByRole("button", { name: "Cancel" });
  await cancel.click();
  const others: Partial<BackupWork>[] = [
    {
      kind: {
        kind: "gettingFile",
        source: { kind: "home", olderDay: null },
      },
    },
    { kind: { kind: "undoing", previewed: null } },
    RESTORING,
    { kind: { kind: "backingUp" }, stage: "saving" },
  ];
  const offered: number[] = [];
  for (const other of others) {
    await screen.rerender({ underWay: [fetching({ beganAtMs: 0, ...other })] });
    offered.push(cancel.elements().length);
  }

  expect(onCancel).toHaveBeenCalledExactlyOnceWith(1);
  expect(offered).toEqual(others.map(() => 0));
});

describe("the offer of a notification", () => {
  const NOTIFY = "Notify me when it’s done";

  /** An offer for work that began long ago, which Android then answers as said. */
  async function offered(
    answer: NotificationAccess = "allowed",
  ): Promise<NotifyOffer> {
    const answering = (data: NotificationAccess) => () =>
      Promise.resolve({ status: "ok" as const, data });
    const notify = new NotifyOffer({
      notificationAccess: answering("notAsked"),
      askForNotifications: answering(answer),
    });
    notify.follow(0);
    await pass(0);
    return notify;
  }

  test("shares the row of Cancel, after it, and stays once Cancel is gone", async () => {
    const notify = await offered();
    const screen = await render(LongJobHarness, {
      underWay: [fetching({ beganAtMs: 0 })],
      notify,
    });
    const offer = screen.getByRole("button", { name: NOTIFY });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    const [first, second] = [cancel, offer].map((button) =>
      button.element().getBoundingClientRect(),
    );
    await screen.rerender({
      underWay: [fetching({ ...RESTORING, beganAtMs: 0 })],
    });

    expect(second?.top).toBe(first?.top);
    expect(second?.left).toBeGreaterThanOrEqual(first?.right ?? Infinity);
    await expect.element(cancel).not.toBeInTheDocument();
    await expect.element(offer).toBeVisible();
  });

  test("hands the focus to what started the fetch once Android has answered", async () => {
    const screen = await render(LongJobHarness, {
      underWay: [fetching({ beganAtMs: 0 })],
      notify: await offered(),
    });
    const offer = screen.getByRole("button", { name: NOTIFY });

    await offer.click();

    await expect.element(offer).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Start" }))
      .toHaveFocus();
  });

  test("never takes the focus Cancel held, though it is the nearest that could", async () => {
    const screen = await render(LongJobHarness, {
      underWay: [fetching({ beganAtMs: 0 })],
      isStarterOff: true,
      hasOther: false,
      notify: await offered(),
    });
    const cancel = screen.getByRole("button", { name: "Cancel" });
    cancel.element().focus();

    await screen.rerender({
      underWay: [fetching({ ...RESTORING, beganAtMs: 0 })],
    });

    await expect.element(cancel).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: NOTIFY }))
      .toBeVisible();
    await expect
      .element(screen.getByRole("button", { name: "Before" }))
      .toHaveFocus();
  });

  test("keeps the focus it holds when Cancel goes", async () => {
    const notify = await offered();
    const screen = await render(LongJobHarness, {
      underWay: [fetching({ beganAtMs: 0 })],
      notify,
    });
    const offer = screen.getByRole("button", { name: NOTIFY });
    offer.element().focus();

    await screen.rerender({
      underWay: [fetching({ ...RESTORING, beganAtMs: 0 })],
    });

    await expect
      .element(screen.getByRole("button", { name: "Cancel" }))
      .not.toBeInTheDocument();
    await expect.element(offer).toHaveFocus();
  });
});

test("the words' space stays when only the words go", async () => {
  const underWay = [fetching({ beganAtMs: 0 })];
  const screen = await render(LongJobHarness, { underWay });
  const top = () =>
    screen.getByRole("progressbar").element().getBoundingClientRect().top;
  const withWords = top();
  await screen.rerender({ underWay, line: "space" });
  const withSpace = top();
  await screen.rerender({ underWay, line: "none" });

  expect(withSpace).toBe(withWords);
  expect(top()).toBeLessThan(withWords);
});

describe("where the focus goes once Cancel is gone", () => {
  const ENDINGS = [
    ["the fetch is given up", []],
    ["a restore takes its place", [fetching(RESTORING)]],
  ] as const;

  for (const [ending, underWay] of ENDINGS) {
    test(`to what started the fetch when ${ending} while Cancel holds it`, async () => {
      const screen = await render(LongJobHarness, { underWay: [fetching()] });
      await pass(2_000);
      const cancel = screen.getByRole("button", { name: "Cancel" });
      await expect.element(cancel).toBeVisible();
      cancel.element().focus();

      await screen.rerender({ underWay });

      await expect.element(cancel).not.toBeInTheDocument();
      await expect
        .element(screen.getByRole("button", { name: "Start" }))
        .toHaveFocus();
    });

    for (const [nearest, hasOther] of [
      ["Other", true],
      ["Before", false],
    ] as const) {
      test(`to ${nearest}, the nearest that takes it, when ${ending} while what started the fetch is off`, async () => {
        const screen = await render(LongJobHarness, {
          underWay: [fetching()],
          isStarterOff: true,
          hasOther,
        });
        await pass(2_000);
        const cancel = screen.getByRole("button", { name: "Cancel" });
        await expect.element(cancel).toBeVisible();
        cancel.element().focus();

        await screen.rerender({ underWay });

        await expect.element(cancel).not.toBeInTheDocument();
        await expect
          .element(screen.getByRole("button", { name: nearest }))
          .toHaveFocus();
      });
    }

    test(`nowhere when ${ending} while something else holds it`, async () => {
      const screen = await render(LongJobHarness, { underWay: [fetching()] });
      await pass(2_000);
      const cancel = screen.getByRole("button", { name: "Cancel" });
      await expect.element(cancel).toBeVisible();
      const other = screen.getByRole("button", { name: "Other" });
      other.element().focus();

      await screen.rerender({ underWay });

      await expect.element(cancel).not.toBeInTheDocument();
      await expect.element(other).toHaveFocus();
    });
  }
});
