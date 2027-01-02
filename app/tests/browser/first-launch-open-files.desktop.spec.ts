import { goToStep } from "./first-launch-steps.ts";
import { boxOf, DEFAULT_BACKEND, expect, test } from "./fixtures.ts";

const CHOICES_STEP = 3;

function folder(kind: "home" | "linked", name: string) {
  return { id: name, kind, name, location: `~/${name}`, isAvailable: true };
}

for (const { platform, inset } of [
  { platform: "linux", inset: 14 },
  { platform: "macos", inset: 0 },
] as const) {
  test.describe(`the choices step on ${platform}`, () => {
    test.use({
      platform,
      viewport: { width: 1280, height: 800 },
      backend: {
        ...DEFAULT_BACKEND,
        firstLaunchFinished: () => false,
        libraryFolders: () => ({
          folders: [folder("home", "Omnileaf"), folder("linked", "Comics")],
          next: null,
        }),
      },
    });

    test("stands the switch for comic files at the end of its row", async ({
      page,
    }) => {
      await goToStep(page, CHOICES_STEP);
      const row = page.getByRole("region", { name: /^Open comic/ });
      const words = await boxOf(row.getByRole("heading"));
      const turn = await boxOf(row.getByRole("switch"));
      const whole = await boxOf(row);

      expect(turn.x + turn.width).toBeCloseTo(whole.x + whole.width - inset, 0);
      expect(turn.x).toBeGreaterThan(words.x + words.width - 1);
      expect(turn.y).toBeLessThan(whole.y + whole.height / 2);
    });
  });
}
