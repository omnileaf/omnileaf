import { setTimeout as delay } from "node:timers/promises";

import type { Page } from "@playwright/test";

import {
  answeringAfter,
  commandsAsked,
  type FakeBackend,
} from "./fake-backend.ts";
import { DEFAULT_BACKEND, expect, framesPassed, test } from "./fixtures.ts";
import {
  answerOnceReleased,
  type HeldReads,
  releaseEvery,
} from "./held-reads.ts";

const HOME =
  /^(Where Omnileaf saves your data|Your backups and books are in Files)$/;

const HEADINGS = {
  welcome: "Welcome to Omnileaf",
  home: HOME,
  link: "Already have comics or books?",
  choices: "A few choices",
  ready: "Your library is empty for now",
} as const;

type Step = keyof typeof HEADINGS;

interface Press {
  readonly button: string;
  readonly leadsTo: Step;
}

const FORWARD: readonly Press[] = [
  { button: "Get started", leadsTo: "home" },
  { button: "Continue", leadsTo: "link" },
  { button: "Skip", leadsTo: "choices" },
  { button: "Continue", leadsTo: "ready" },
];

const BACK_AND_ON: readonly Press[] = [
  { button: "Get started", leadsTo: "home" },
  { button: "Back", leadsTo: "welcome" },
  { button: "Get started", leadsTo: "home" },
  { button: "Continue", leadsTo: "link" },
  { button: "Back", leadsTo: "home" },
  { button: "Continue", leadsTo: "link" },
  { button: "Skip", leadsTo: "choices" },
  { button: "Back", leadsTo: "link" },
  { button: "Skip", leadsTo: "choices" },
  { button: "Continue", leadsTo: "ready" },
];

const WAYS = { forward: FORWARD, "back and on": BACK_AND_ON } as const;

const saves: HeldReads = { isHolding: false, waiting: [] };
let answersAfterMs = 0;
let timesKept = 0;

const BACKEND: FakeBackend = answeringAfter(
  {
    ...DEFAULT_BACKEND,
    firstLaunchFinished: () => false,
    libraryFolders: () => ({
      folders: [
        {
          kind: "home",
          id: "1",
          name: "Omnileaf",
          location: "/data/Omnileaf",
          isAvailable: true,
        },
      ],
      next: null,
    }),
    setLibraryAdultContent: async () => {
      timesKept += 1;
      await answerOnceReleased(saves);
      return null;
    },
  },
  () => (answersAfterMs === 0 ? Promise.resolve() : delay(answersAfterMs)),
);

test.use({ backend: BACKEND });

test.beforeEach(() => {
  answersAfterMs = 0;
  timesKept = 0;
  releaseEvery(saves);
});

async function openWelcome(page: Page): Promise<void> {
  await page.goto("/first-launch");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    HEADINGS.welcome,
  );
}

/** Presses each button from inside the page as soon as its step is drawn, and tells which step each press showed and which one its history entry holds. */
async function pressAsDrawn(
  page: Page,
  presses: readonly Press[],
): Promise<readonly { heading: string; entry: string }[]> {
  return page.evaluate(
    async (names) => {
      const heading = (): string =>
        document.querySelector("main h1")?.textContent.trim() ?? "";
      const entry = (): string => {
        const kept = Object.values(
          history.state as Record<string, unknown>,
        ).find(
          (value): value is { state: string } =>
            typeof value === "object" && value !== null && "state" in value,
        );
        const [fields, ...values] = JSON.parse(kept?.state ?? "[{}]") as [
          { firstLaunchStep?: number },
          ...unknown[],
        ];
        return fields.firstLaunchStep === undefined
          ? "welcome"
          : String(values[fields.firstLaunchStep - 1]);
      };
      const redrawn = (before: string): Promise<void> =>
        new Promise((settle) => {
          const watching = new MutationObserver(() => {
            if (heading() !== before && heading() !== "") {
              watching.disconnect();
              settle();
            }
          });
          watching.observe(document.body, { childList: true, subtree: true });
        });
      const shown: { heading: string; entry: string }[] = [];
      for (const name of names) {
        const button = [
          ...document.querySelectorAll<HTMLButtonElement>("main button"),
        ].find(
          (candidate) =>
            candidate.checkVisibility() &&
            (candidate.ariaLabel ?? candidate.textContent.trim()).startsWith(
              name,
            ),
        );
        if (button === undefined) {
          throw new Error(`"${heading()}" has no ${name}`);
        }
        const next = redrawn(heading());
        button.click();
        await next;
        shown.push({ heading: heading(), entry: entry() });
      }
      return shown;
    },
    presses.map(({ button }) => button),
  );
}

function shownBy({ leadsTo }: Press): { heading: unknown; entry: Step } {
  return {
    heading: expect.stringMatching(HEADINGS[leadsTo]),
    entry: leadsTo,
  };
}

for (const answersIn of [0, 50, 500]) {
  for (const [way, presses] of Object.entries(WAYS)) {
    test(
      `takes every press made as its step is drawn, going ${way} with answers after ${String(answersIn)} ms`,
      { tag: "@native" },
      async ({ page }) => {
        answersAfterMs = answersIn;
        await openWelcome(page);

        const shown = await pressAsDrawn(page, presses);

        expect(shown).toEqual(presses.map(shownBy));
        expect(timesKept).toBe(1);
        for (const earlier of ["choices", "link", "home", "welcome"] as const) {
          await page.evaluate(() => {
            history.back();
          });
          await expect(page.getByRole("heading", { level: 1 })).toHaveText(
            HEADINGS[earlier],
          );
        }
      },
    );
  }
}

test(
  "stays on the step Back led to while the choices were still being kept",
  { tag: "@native" },
  async ({ page }) => {
    await openWelcome(page);
    await pressAsDrawn(page, FORWARD.slice(0, 3));
    saves.isHolding = true;
    const heading = page.getByRole("heading", { level: 1 });
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect.poll(() => saves.waiting.length).toBe(1);
    await page
      .getByRole("button", { name: "Back", exact: true })
      .filter({ visible: true })
      .click();
    await expect(heading).toHaveText(HEADINGS.link);

    releaseEvery(saves);
    await expect
      .poll(async () => (await commandsAsked(page)).unanswered)
      .toBe(0);
    await framesPassed(page);

    await expect(heading).toHaveText(HEADINGS.link);
  },
);

const SLOW_BACK_MS = 200;

/** Has history step back only a while after it is asked, as a busy browser does. */
async function slowHistoryBack(page: Page): Promise<void> {
  await page.evaluate((ms) => {
    const goBack = history.back.bind(history);
    history.back = () => {
      setTimeout(goBack, ms);
    };
  }, SLOW_BACK_MS);
}

for (const { from, button, before } of [
  { from: "link", button: "Skip", before: "home" },
  { from: "choices", button: "Continue", before: "link" },
  { from: "choices", button: "Back", before: "link" },
] as const) {
  test(
    `takes no press on ${button} at the ${from} step once Back has begun there`,
    { tag: "@native" },
    async ({ page }) => {
      await openWelcome(page);
      await pressAsDrawn(page, FORWARD.slice(0, from === "link" ? 2 : 3));
      await slowHistoryBack(page);

      const seen = await page.evaluate(
        async ({ name, settlesMs }) => {
          const heading = (): string =>
            document.querySelector("main h1")?.textContent.trim() ?? "";
          const pressNow = (wanted: string): void => {
            [...document.querySelectorAll<HTMLButtonElement>("main button")]
              .find(
                (candidate) =>
                  candidate.checkVisibility() &&
                  (
                    candidate.ariaLabel ?? candidate.textContent.trim()
                  ).startsWith(wanted),
              )
              ?.click();
          };
          const entries = history.length;
          const headings = [heading()];
          new MutationObserver(() => {
            if (heading() !== "" && heading() !== headings.at(-1)) {
              headings.push(heading());
            }
          }).observe(document.body, { childList: true, subtree: true });
          pressNow("Back");
          await new Promise((settle) => setTimeout(settle, settlesMs / 4));
          pressNow(name);
          await new Promise((settle) => setTimeout(settle, settlesMs * 3));
          return { headings, added: history.length - entries };
        },
        { name: button, settlesMs: SLOW_BACK_MS },
      );

      expect(seen).toEqual({
        headings: [HEADINGS[from], expect.stringMatching(HEADINGS[before])],
        added: 0,
      });
      expect(timesKept).toBe(0);
      await page.getByRole("button", { name: /^(Continue|Skip)/ }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        HEADINGS[from],
      );
    },
  );
}
