import { globSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

import { PAGES_IN_PHONE_FORM, thriftyStyles } from "./phone-form-rules.ts";

const NARROW = "@media not all and (width>=600px)";
const WIDE = "@media (width>=600px)";
const FORM =
  ":where([data-phone-form],[data-phone-form] :not([data-own-form],[data-own-form] *))";
const IOS = ":where([data-platform=ios],[data-platform=ios] *)";
const ANDROID = ":where([data-platform=android],[data-platform=android] *)";

test("keeps both forms of a class the reader names", () => {
  const sheet = `${NARROW}{.max-medium\\:p-lg{padding:1rem}}.max-medium\\:p-lg${FORM}{padding:1rem}${WIDE}{.medium\\:p-0\\.5:not(${FORM}){padding:2px}}`;

  expect(
    thriftyStyles(sheet, { ios: 'class="max-medium:p-lg medium:p-0.5"' }),
  ).toBe(sheet);
});

test("leaves out the phone's form of a class the reader never names, and joins what stood on either side", () => {
  expect(
    thriftyStyles(
      `${NARROW}{.max-medium\\:a{x:1}}.max-medium\\:a${FORM}{x:1}${NARROW}{.max-medium\\:b{x:2}}.max-medium\\:b${FORM}{x:2}${WIDE}{.medium\\:c:not(${FORM}){x:3}}`,
      { ios: "nothing", android: "nothing" },
    ),
  ).toBe(
    `${NARROW}{.max-medium\\:a{x:1}.max-medium\\:b{x:2}}${WIDE}{.medium\\:c{x:3}}`,
  );
});

test("leaves out the phone's form of a class for other platforms, however the reader uses it", () => {
  const sources = "android:max-medium:a ios:max-medium:b";

  expect(
    thriftyStyles(
      `.android\\:max-medium\\:a${ANDROID}${FORM}{x:1}.ios\\:max-medium\\:b${IOS}${FORM}{x:2}`,
      { ios: sources },
    ),
  ).toBe(`.ios\\:max-medium\\:b${IOS}${FORM}{x:2}`);
});

test("keeps the form of each platform's own classes for the parts that platform draws in it", () => {
  expect(
    thriftyStyles(
      `.android\\:max-medium\\:a${ANDROID}${FORM}{x:1}.ios\\:max-medium\\:b${IOS}${FORM}{x:2}.max-medium\\:c${FORM}{x:3}`,
      { android: "android:max-medium:a max-medium:c", ios: "" },
    ),
  ).toBe(
    `.android\\:max-medium\\:a${ANDROID}${FORM}{x:1}.max-medium\\:c${FORM}{x:3}`,
  );
});

test("drops one selector of a list and keeps the others", () => {
  expect(
    thriftyStyles(`.max-medium\\:a${FORM},.plain,.max-medium\\:b${FORM}{x:1}`, {
      ios: "max-medium:b",
    }),
  ).toBe(`.plain,.max-medium\\:b${FORM}{x:1}`);
});

test("reads a class that starts with a number or holds brackets and commas", () => {
  const sheet = `.\\32 xl\\:max-medium\\:a${FORM}{x:1}.max-medium\\:\\[inline-size\\,margin\\]${FORM}{x:2}`;

  expect(
    thriftyStyles(sheet, {
      ios: "2xl:max-medium:a max-medium:[inline-size,margin]",
    }),
  ).toBe(sheet);
});

test("copies everything else as it stands", () => {
  const sheet = `@layer theme,base;@layer base{:root{--a:"{;}"}}@supports (color:red){.a{x:url("a}b")}}@keyframes turn{to{rotate:1turn}}@property --b{syntax:"*";inherits:false}`;

  expect(thriftyStyles(sheet, {})).toBe(sheet);
});

test("refuses a stylesheet cut off in the middle of a rule", () => {
  expect(() => thriftyStyles(".a{x:1", {})).toThrow("find the end of a block");
});

test("knows every page that holds the phone's form", () => {
  const holding = globSync("src/routes/**/*.svelte").flatMap((file) => {
    const [, platform] =
      /holdPhoneForm\("(android|ios)"\)/u.exec(readFileSync(file, "utf8")) ??
      [];
    return platform === undefined ? [] : [{ platform, page: `/${file}` }];
  });

  expect(holding.length).toBeGreaterThan(0);
  for (const { platform, page } of holding) {
    expect(
      Object.entries(PAGES_IN_PHONE_FORM).find(
        ([name]) => name === platform,
      )?.[1],
    ).toContain(page);
  }
});
