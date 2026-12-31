import "../../app.css";

import { expect, test } from "vitest";
import { render } from "vitest-browser-svelte";

import ReadingStats from "./ReadingStats.svelte";

const TWO_HOURS_S = 7200;

test("keeps a time still counting up within the space of the whole one", async () => {
  document.documentElement.dataset.platform = "android";
  const { container } = await render(ReadingStats, {
    title: "Volume 1",
    readSeconds: TWO_HOURS_S,
    pageCount: 1,
    secondsPerPage: 1,
    isOnPhone: true,
    counted: 0.8,
  });
  const soFar = container.querySelector("[data-counted-so-far]");
  const figure = soFar?.parentElement;
  figure?.style.setProperty("inline-size", "2ch");

  expect(soFar?.textContent.trim()).toContain("36");
  expect(figure?.scrollWidth).toBe(figure?.clientWidth);
});
