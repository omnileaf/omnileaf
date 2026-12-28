import { expect, test } from "vitest";

import { useAppSession } from "./app-session.ts";
import { xpath } from "./webdriver.ts";

const SHOW_A_LINE = `
  const line = document.createElement("p");
  line.id = "soon-gone";
  line.textContent = "Soon gone";
  document.body.append(line);
`;
const REMOVE_THE_LINE = `
  window.uncaughtInThePage = [];
  window.addEventListener("error", (event) => {
    window.uncaughtInThePage.push(event.message);
  });
  document.getElementById("soon-gone").remove();
`;

const appSession = useAppSession();

test("keeps a match the page removed from reaching the app as an error of its own", async () => {
  await appSession().run(SHOW_A_LINE);
  const line = await appSession().waitFor(xpath("//p[@id='soon-gone']"));
  await appSession().run(REMOVE_THE_LINE);

  await line.clickUnlessStale();

  expect(await appSession().run("return window.uncaughtInThePage;")).toEqual(
    [],
  );
});
