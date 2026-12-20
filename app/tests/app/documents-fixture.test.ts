import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { withDocumentsFixture } from "./documents-fixture.ts";
import {
  useSampleLibraryFromFiles,
  withSampleLibraryOnDevice,
} from "./files-sample-library.ts";
import type { Session } from "./webdriver.ts";

const DOCUMENTS = "/sdcard/Documents/";
const EXISTING = [
  "Sample Library",
  "Sample Library moved away",
  "Omnileaf Home Test",
];
const SETTLE_MS = 50;
const SENTINEL = "existing library";
const { deviceCommand, hooks } = vi.hoisted(() => ({
  deviceCommand: vi.fn<(args: readonly string[]) => void | Promise<void>>(),
  hooks: {
    beforeAll: [] as Array<() => Promise<void>>,
    afterAll: [] as Array<() => Promise<void>>,
  },
}));

vi.mock("vitest", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vitest")>()),
  beforeAll: (hook: () => Promise<void>) => hooks.beforeAll.push(hook),
  afterAll: (hook: () => Promise<void>) => hooks.afterAll.push(hook),
}));

vi.mock("./app-session.ts", () => ({
  FINISHED_SCAN_REPORT: "scan report",
  mainNavigationLink: () => "link",
  openLibraryPage: () => Promise.reject(new Error("the library never opened")),
}));

vi.mock("node:child_process", () => ({
  execFile: (
    program: string,
    args: readonly string[],
    _options: unknown,
    callback: (error: Error | null, output?: { stdout: string }) => void,
  ) => {
    Promise.resolve()
      .then(() => {
        if (program !== "adb")
          throw new Error(`unexpected command: ${program}`);
        return deviceCommand(args);
      })
      .then(
        () => {
          callback(null, { stdout: "" });
        },
        (error: unknown) => {
          callback(error instanceof Error ? error : new Error(String(error)));
        },
      );
  },
}));

let local: string;
let documents: string;
let sample: string;

vi.mock("./sample-library.ts", () => ({
  SAMPLE_LIBRARY: { name: "Sample Library" },
  createSampleLibrary: () =>
    Promise.resolve({ folder: sample, remove: vi.fn() }),
}));

function localPath(argument = ""): string {
  const remote = argument.replace(/^'|'$/g, "");
  if (!remote.startsWith(DOCUMENTS) || remote.split("/").includes("..")) {
    throw new Error(`unexpected path: ${remote}`);
  }
  return join(documents, remote.slice(DOCUMENTS.length));
}

function simulateDevice(args: readonly string[]): void {
  const [transport, command, first, second] = args;
  if (transport === "push" && command !== undefined) {
    cpSync(command, localPath(first), { recursive: true });
    return;
  }
  switch (command) {
    case "mkdir":
      mkdirSync(localPath(first));
      return;
    case "mv":
      renameSync(localPath(first), localPath(second));
      return;
    case "rm":
      if (first !== "-rf") break;
      rmSync(localPath(second), { recursive: true, force: true });
      return;
  }
  throw new Error(`unexpected command: ${args.join(" ")}`);
}

beforeEach(() => {
  local = mkdtempSync(join(tmpdir(), "android-documents-fixture-"));
  documents = join(local, "Documents");
  sample = join(local, "local-sample");
  mkdirSync(documents);
  mkdirSync(sample);
  writeFileSync(join(sample, "fixture.cbz"), "generated test book");
  for (const name of EXISTING) {
    mkdirSync(join(documents, name));
    writeFileSync(join(documents, name, "sentinel.cbz"), SENTINEL);
  }
  deviceCommand.mockImplementation(simulateDevice);
});

afterEach(() => {
  hooks.beforeAll.length = 0;
  hooks.afterAll.length = 0;
  rmSync(local, { recursive: true, force: true });
  vi.resetAllMocks();
});

function expectOnlyExistingLibraries(): void {
  expect(readdirSync(documents).sort()).toEqual([...EXISTING].sort());
  for (const name of EXISTING) {
    expect(readFileSync(join(documents, name, "sentinel.cbz"), "utf8")).toBe(
      SENTINEL,
    );
  }
}

test.each([false, true])(
  "sample fixture owns its moved folder (failure=%s)",
  async (fail) => {
    const run = withSampleLibraryOnDevice(async (fixture) => {
      const original = join(documents, fixture.parent, fixture.name);
      expect(existsSync(join(original, "fixture.cbz"))).toBe(true);

      await fixture.moveAway();

      expect(existsSync(original)).toBe(false);
      expect(existsSync(join(`${original} moved away`, "fixture.cbz"))).toBe(
        true,
      );
      if (fail) throw new Error("fixture test failed");
    });
    if (fail) await expect(run).rejects.toThrow("fixture test failed");
    else await run;

    expectOnlyExistingLibraries();
  },
);

test.each([false, true])(
  "home fixture owns its chosen directory (failure=%s)",
  async (fail) => {
    const run = withDocumentsFixture("Omnileaf Home Test", ({ path, name }) => {
      expect(localPath(path)).toBe(join(documents, name));
      writeFileSync(join(localPath(path), "new-library.db"), "test data");
      return fail
        ? Promise.reject(new Error("fixture test failed"))
        : Promise.resolve();
    });
    if (fail) await expect(run).rejects.toThrow("fixture test failed");
    else await run;

    expectOnlyExistingLibraries();
  },
);

test("a collision leaves the existing directory intact", async () => {
  let occupied = "";
  deviceCommand.mockImplementationOnce((args) => {
    occupied = localPath(args[2]);
    mkdirSync(occupied);
    writeFileSync(join(occupied, "sentinel.cbz"), SENTINEL);
    simulateDevice(args);
  });
  const use = vi.fn();

  await expect(withDocumentsFixture("Omnileaf Home Test", use)).rejects.toThrow(
    /EEXIST/,
  );

  expect(use).not.toHaveBeenCalled();
  expect(readFileSync(join(occupied, "sentinel.cbz"), "utf8")).toBe(SENTINEL);
  expect(deviceCommand).toHaveBeenCalledTimes(1);
});

test("cleans up a partially pushed sample before the test runs", async () => {
  deviceCommand.mockImplementation((args) => {
    simulateDevice(args);
    if (args[0] === "push") throw new Error("transfer interrupted");
  });
  const use = vi.fn();

  await expect(withSampleLibraryOnDevice(use)).rejects.toThrow(
    "transfer interrupted",
  );

  expect(use).not.toHaveBeenCalled();
  expectOnlyExistingLibraries();
});

test("a setup that fails once its folder exists still has the folder removed by the after hook", async () => {
  useSampleLibraryFromFiles(vi.fn<() => Session>());
  const [setup] = hooks.beforeAll;
  const [teardown] = hooks.afterAll;

  await expect(setup?.()).rejects.toThrow("the library never opened");
  await teardown?.();

  expectOnlyExistingLibraries();
});

test("a push that finishes after the setup timed out leaves no folder behind", async () => {
  let finishPush = (): void => {};
  deviceCommand.mockImplementation((args) => {
    if (args[0] !== "push") {
      simulateDevice(args);
      return undefined;
    }
    return new Promise<void>((resolve) => {
      finishPush = () => {
        simulateDevice(args);
        resolve();
      };
    });
  });
  useSampleLibraryFromFiles(vi.fn<() => Session>());
  const [setup] = hooks.beforeAll;
  const [teardown] = hooks.afterAll;
  const settled = setup?.().catch(() => undefined);
  await vi.waitFor(() => {
    expect(deviceCommand).toHaveBeenCalledWith(
      expect.arrayContaining(["push"]),
    );
  });

  const removed = teardown?.();
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  finishPush();
  await Promise.all([settled, removed]);

  expectOnlyExistingLibraries();
});
