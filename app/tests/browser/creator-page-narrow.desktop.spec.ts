import { boxOf, expect, test } from "./fixtures.ts";
import { FakeShelf, SERIES_ID, SERIES_TITLE } from "./series-shelf.ts";

const CREATOR = "Author A";
const SMALLEST_WINDOW = { width: 360, height: 480 } as const;
const ROOM_BELOW_BACK = 8;

test.use({
  viewport: SMALLEST_WINDOW,
  platform: "linux",
  backend: {
    ...new FakeShelf([{ state: "read" }]).backend(),
    creatorSeries: () => [
      {
        id: SERIES_ID,
        localNumber: 1,
        title: SERIES_TITLE,
        cover: null,
        roles: ["writer"],
      },
    ],
  },
});

test("stands the creator's name clear of the Back button in the smallest window", async ({
  page,
}) => {
  await page.goto(`/creator/${encodeURIComponent(CREATOR)}`);
  const name = page.getByRole("heading", { level: 1, name: CREATOR });
  await expect(name).toBeVisible();

  const back = await boxOf(
    page.getByRole("main").getByRole("link", { name: "Back to the library" }),
  );
  const title = await boxOf(name);

  expect(back.y).toBeGreaterThanOrEqual(ROOM_BELOW_BACK);
  expect(title.y - (back.y + back.height)).toBeGreaterThanOrEqual(
    ROOM_BELOW_BACK,
  );
});
