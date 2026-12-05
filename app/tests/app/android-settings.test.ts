import { expect, test } from "vitest";

import {
  ANDROID_MAIN_ACTIVITY,
  ANDROID_TEST_APP_ID,
  ANDROID_TEST_MAIN_COMPONENT,
} from "./android-settings.ts";

test("the test app's main component is its own ID with the activity the shipping app declares", () => {
  expect(ANDROID_TEST_MAIN_COMPONENT).toBe(
    `${ANDROID_TEST_APP_ID}/${ANDROID_MAIN_ACTIVITY}`,
  );
  expect(ANDROID_TEST_MAIN_COMPONENT).toBe(
    "app.omnileaf.e2e/app.omnileaf.MainActivity",
  );
});
