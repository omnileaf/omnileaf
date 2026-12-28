import { describe, expect, test } from "vitest";

import type { LibraryListing } from "./bindings.ts";
import type { FakeBackend } from "./fake-backend.ts";
import { answeringForSections, FROM_ITS_LISTS } from "./section-reads.ts";

const LISTING = { filter: {} } as unknown as LibraryListing;
const LISTED = [{ id: "a" }, { id: "b" }, { id: "c" }];

function backendWith(answers: Partial<FakeBackend> = {}): FakeBackend {
  return {
    ...FROM_ITS_LISTS,
    librarySeries: () => ({ series: LISTED, next: null }),
    ...answers,
  } as unknown as FakeBackend;
}

function wrappedLater(backend: FakeBackend): FakeBackend {
  return Object.fromEntries(
    Object.entries(backend).map(([name, answer]) => [
      name,
      async (...asked: unknown[]) => {
        await Promise.resolve();
        return Reflect.apply(
          answer as (...given: unknown[]) => unknown,
          undefined,
          asked,
        );
      },
    ]),
  ) as unknown as FakeBackend;
}

describe.each([
  { state: "as it is", shaped: (backend: FakeBackend) => backend },
  { state: "with every answer wrapped", shaped: wrappedLater },
])("a backend $state", ({ shaped }) => {
  test("reads a section through its own lists", async () => {
    const backend = answeringForSections(shaped(backendWith()));

    const read = await backend.librarySeriesThrough(
      { kind: "all" },
      2,
      LISTING,
    );

    expect(read).toEqual({ series: LISTED, next: null });
  });

  test("finds a series's place in its own lists", async () => {
    const backend = answeringForSections(shaped(backendWith()));

    const place = await backend.librarySeriesPlace(
      { kind: "all" },
      "c",
      LISTING,
    );

    expect(place).toBe(2);
  });

  test("keeps answers of its own", async () => {
    const backend = answeringForSections(
      shaped(backendWith({ librarySeriesPlace: () => 41 })),
    );

    expect(
      await backend.librarySeriesPlace({ kind: "all" }, "c", LISTING),
    ).toBe(41);
  });

  test("passes on a failure of its own", async () => {
    const backend = answeringForSections(
      shaped(
        backendWith({
          librarySeriesPlace: () => {
            throw new Error("the read failed");
          },
        }),
      ),
    );

    await expect(
      Promise.resolve().then(() =>
        backend.librarySeriesPlace({ kind: "all" }, "c", LISTING),
      ),
    ).rejects.toThrow("the read failed");
  });
});
