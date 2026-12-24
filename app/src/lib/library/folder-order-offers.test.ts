import { expect, test } from "vitest";

import type { FolderScan } from "#lib/ipc/bindings.ts";

import { FolderOrderOffers } from "./folder-order-offers.ts";

const KEY = "omnileaf.folderOrderOffers";

function dropped(folder: string, name: string): FolderScan {
  return {
    folder: folder as NonNullable<FolderScan["folder"]>,
    name,
    series: 1,
    books: 1,
    unreadableBooks: 0,
    unsupportedBooks: 0,
    unreadableFolders: 0,
  };
}

function storeHolding(stored?: string) {
  const values = new Map(stored === undefined ? [] : [[KEY, stored]]);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
  };
}

function namesOf(orders: FolderOrderOffers): string[] {
  return orders.offers.map(({ name }) => name);
}

test("keeps the offers nobody answered for the next start, oldest first", () => {
  const store = storeHolding();
  const before = new FolderOrderOffers(store);
  before.offerDropped([dropped("24", "First"), dropped("25", "Second")]);
  before.offerDropped([dropped("26", "Third")]);
  const [, second] = before.offers;
  before.dismiss(second?.folder ?? expect.fail("expected a second offer"));

  expect(namesOf(new FolderOrderOffers(store))).toEqual(["First", "Third"]);
});

test("remembers across a start that an offer was told, until the folder is offered again", () => {
  const store = storeHolding();
  const orders = new FolderOrderOffers(store);
  orders.offerDropped([dropped("24", "First")]);
  const folder =
    orders.offers[0]?.folder ?? expect.fail("expected an offer for the folder");
  expect(orders.isTold(folder)).toBe(false);

  orders.tell(folder);

  const restarted = new FolderOrderOffers(store);
  expect(restarted.isTold(folder)).toBe(true);
  restarted.offerDropped([dropped("24", "First")]);
  expect(restarted.isTold(folder)).toBe(false);
});

test("takes over what another window offered and cleared without losing either window's offers", () => {
  const store = storeHolding();
  const here = new FolderOrderOffers(store);
  const there = new FolderOrderOffers(store);
  here.offerDropped([dropped("24", "First")]);
  there.offerDropped([dropped("25", "Second")]);
  here.followStorage({ key: KEY });
  expect(namesOf(here)).toEqual(["First", "Second"]);

  const [first] = there.offers;
  there.dismiss(first?.folder ?? expect.fail("expected an offer to dismiss"));
  here.followStorage({ key: "omnileaf.language" });
  expect(namesOf(here)).toEqual(["First", "Second"]);
  here.followStorage({ key: KEY });

  expect(namesOf(here)).toEqual(["Second"]);
});

test.each(["not json", "{}", '[{"folder":24,"name":"First","isTold":false}]'])(
  "starts without offers where the store holds %s",
  (stored) => {
    expect(new FolderOrderOffers(storeHolding(stored)).offers).toEqual([]);
  },
);
