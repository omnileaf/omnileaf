import { homedir } from "node:os";

import { expect, test } from "vitest";

import { lastOf, publicLines, withoutSecrets } from "./public-log.ts";

const AT = "2026-12-30 15:33:12.977 Df runningboardd[1926:21127]";

test("keeps a log's own lines and drops the values printed under them", () => {
  const log = [
    "Timestamp               Ty Process[PID:TID]",
    `${AT} Constructed job description:`,
    '	"EnvironmentVariables" => <dictionary> { count = 1, contents =',
    '		"DEPLOY_HOST" => <string> { contents = "build.example" }',
    `${AT} Creating and launching job for: app<app.omnileaf>`,
    "",
  ].join("\n");

  expect(publicLines(log)).toBe(
    [
      `${AT} Constructed job description:`,
      `${AT} Creating and launching job for: app<app.omnileaf>`,
    ].join("\n"),
  );
});

test.each([
  ["an environment", `${AT} launch with environment { HOST = build }`],
  ["a job's variables", `${AT} EnvironmentVariables => { HOST: build }`],
  ["a command's arguments", `${AT} arguments: [upload, build.example]`],
  ["settings in a row", `${AT} spawn PATH=/usr/bin DEPLOY_HOST=build tool`],
])("drops a line that shows %s", (_what, line) => {
  expect(publicLines(line)).toBe("");
});

test("keeps a line that only speaks of an invalid argument", () => {
  const line = `${AT} Memorystatus failed: Invalid argument (22)`;

  expect(publicLines(line)).toBe(line);
});

test.each([
  ["GitHub token", `fetch ghs_${"a1B2".repeat(9)} now`, "fetch … now"],
  ["web token", `with eyJ${"hbGc".repeat(9)}.c2ln`, "with …"],
  ["bearer header", "Authorization: Bearer abc.def", "Authorization: Bearer …"],
  ["option", "tool --api-key abc123 --fast", "tool --api-key … --fast"],
  ["named value", 'password="abc123" next', "password=… next"],
])("hides the value of a %s", (_what, text, hidden) => {
  expect(withoutSecrets(text)).toBe(hidden);
});

test("names no home folder", () => {
  expect(withoutSecrets(`${homedir()}/Library/Developer`)).toBe(
    "~/Library/Developer",
  );
});

test("cuts a long line", () => {
  expect(publicLines(`${AT} ${"x".repeat(1000)}`)).toHaveLength(400);
});

test("keeps the end of a log over its limit, from a whole line on, and says so", () => {
  const log = Array.from({ length: 100 }, (_, at) => `line ${String(at)}`);

  expect(lastOf(log.join("\n"), 17)).toBe(
    "only the last 2 of 100 lines, to stay under 17 characters\nline 98\nline 99",
  );
  expect(lastOf("line 1\nline 2", 17)).toBe("line 1\nline 2");
});
