import { expect, test } from "vitest";

import { noteWhenShown } from "./passing-notice.ts";
import { Session, xpath } from "./webdriver.ts";

const NOTICE = xpath("//p[starts-with(normalize-space(), 'Added ')]");

/** A page that answers each script in turn, and then keeps giving the last answer. */
function pageAnswering(...answers: readonly unknown[]): {
  readonly session: Session;
  readonly scripts: readonly string[];
} {
  const scripts: string[] = [];
  const session = Object.assign(Object.create(Session.prototype) as Session, {
    run: (script: string) => {
      const answer = answers[Math.min(scripts.length, answers.length - 1)];
      scripts.push(script);
      return Promise.resolve(answer);
    },
    page: () => Promise.resolve({ url: "", title: "", text: "" }),
  });
  return { session, scripts };
}

test("has the page look out for the notice before the wait for it starts", async () => {
  const { session, scripts } = pageAnswering(null);

  await noteWhenShown(session, NOTICE);

  expect(scripts).toHaveLength(1);
  expect(scripts[0]).toContain(JSON.stringify(NOTICE.value));
});

test("gives the text the page kept once there is one", async () => {
  const { session } = pageAnswering(null, null, "Added 3 books");
  const noted = await noteWhenShown(session, NOTICE);

  await expect(noted(5_000)).resolves.toBe("Added 3 books");
});

test("fails when the page never kept one", async () => {
  const { session } = pageAnswering(null);
  const noted = await noteWhenShown(session, NOTICE);

  await expect(noted(0)).rejects.toThrow("the notice at");
});
